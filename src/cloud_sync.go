package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

type cloudLocal struct {
	Book   cloudBook
	Seen   [2]uint64
	Images map[string]bool
}
type cloudPending struct {
	state State
	rev   string
	local cloudLocal
	logs  map[string]*AutoLog
}
type cloudSync struct {
	sent          uint64
	lastRun       time.Time
	autoEpoch     time.Time
	mu            sync.Mutex
	a             *AutoCollector
	home, id      string
	slot          int
	dav           *cloudDAV
	pending       *cloudPending
	conflict      string
	message, last string
	paused        bool
}

var errCloudFineTimelineBlocked = errors.New("其他设备仍使用旧版同步格式，请先更新所有设备后再同步细粒度时间线")

// The format gate protects saved boundaries. Optional activity summaries
// do not change the timeline validation rules of older readers.
func hasFineTimeline(st State) bool { return needsTimelineStep(st, 15) }
func needsTimelineStep(st State, step int) bool {
	for _, day := range st.TimelineDays {
		if max(len(day.Blocks), len(day.Applied)) > 1440/step {
			return true
		}
		for _, b := range day.Blocks {
			if b.Start%step != 0 || b.End%step != 0 {
				return true
			}
		}
		for _, b := range day.Applied {
			if b.Start%step != 0 || b.End%step != 0 {
				return true
			}
		}
		for _, d := range day.Dismissed {
			if d.Start%step != 0 || d.End%step != 0 {
				return true
			}
		}
	}
	return false
}

func requireFineTimelinePeers(st State, heads [2]cloudHead, localSlot int) error {
	if !hasFineTimeline(st) {
		return nil
	}
	required := cloudFormatFineTimeline
	if needsTimelineStep(st, 5) {
		required = cloudFormatMinutes
	}
	for i, h := range heads {
		// The local manifest may still be an old-format head from the first
		// upgraded run. This client can rewrite its own head at the new format in
		// the same publish, so only the peer head is a blocker.
		if i == localSlot {
			continue
		}
		if h.Seq != 0 && h.Format < required {
			return errCloudFineTimelineBlocked
		}
	}
	return nil
}

func newCloud(a *AutoCollector) *cloudSync {
	c := &cloudSync{home: filepath.Join(a.home, "cloud-v1"), a: a, id: a.log.DeviceID}
	if runtime.GOOS == "windows" {
		c.slot = 1
	}
	b, e := os.ReadFile(c.path("credentials"))
	if os.IsNotExist(e) {
		return c
	}
	if e == nil {
		b, e = unprotectCloud(c.home, b)
	}
	var auth cloudAuth
	if e == nil {
		e = json.Unmarshal(b, &auth)
	}
	if e == nil {
		c.dav, e = newDAV(c.home, auth)
	}
	if e != nil {
		c.message = "无法读取本机凭据，请重新配对"
	}
	if c.dav != nil && c.dav.usage.LastSuccess > 0 {
		c.last = time.Unix(c.dav.usage.LastSuccess, 0).Format("01-02 15:04:05")
	}
	_, e = os.Stat(c.path("paused"))
	c.paused = e == nil
	return c
}
func (c *cloudSync) path(n string) string { return filepath.Join(c.home, n) }
func (c *cloudSync) configure(ctx context.Context, auth cloudAuth, create bool) error {
	if auth.Email == "" || auth.Password == "" {
		return errors.New("请填写登录邮箱及 WebDAV 应用密码")
	}
	if e := os.MkdirAll(c.home, 0700); e != nil {
		return e
	}
	if create {
		auth.Key = randomKey()
	}
	if c.dav != nil {
		if create || auth.Email != c.dav.auth.Email {
			return errors.New("已绑定仓库，请勿切换账号")
		}
		if auth.Key == "" {
			auth.Key = c.dav.auth.Key
		}
		if auth.Key != c.dav.auth.Key {
			return errors.New("密钥与本机不符")
		}
	}
	d, e := newDAV(c.home, auth)
	if e != nil {
		return e
	}
	if create {
		if _, err := os.Stat(c.path("credentials")); !os.IsNotExist(err) {
			return errors.New("本机已有配置，请使用原密钥")
		}
		if _, e = d.request(ctx, "MKCOL", "", nil); e != nil {
			return e
		}
	}
	found := false
	for i := range 2 {
		h, err := d.head(ctx, i)
		if errors.Is(err, missingCloud) {
			continue
		}
		if err != nil {
			return err
		}
		if i == c.slot && h.Device != c.id {
			return errors.New("同平台已有另一台电脑绑定，已阻止覆盖")
		}
		found = true
	}
	if !create && !found && c.dav == nil {
		return errors.New("未找到首台电脑的快照，请先在首台完成同步")
	}
	if create && found {
		return errors.New("云端已有数据，请使用原配对密钥")
	}
	secret, e := protectCloud(c.home, []byte(encoded(auth)))
	if e != nil {
		return e
	}
	if e = atomicWrite(c.path("credentials"), secret); e != nil {
		return e
	}
	c.dav = d
	return nil
}
func (c *cloudSync) local() (cloudLocal, error) {
	var l cloudLocal
	b, e := os.ReadFile(c.path("state.json"))
	if os.IsNotExist(e) {
		return l, nil
	}
	if e != nil {
		return l, e
	}
	e = json.Unmarshal(b, &l)
	if e == nil && len(l.Book) == 0 {
		e = errors.New("本机同步进度不完整")
	}
	return l, e
}
func (c *cloudSync) checkpoint(l cloudLocal) error {
	b := []byte(encoded(l))
	if prev, err := os.ReadFile(c.path("state.json")); err == nil && bytes.Equal(prev, b) {
		return nil
	}
	return atomicWrite(c.path("state.json"), b)
}
func (c *cloudSync) apply(p *cloudPending) error {
	s := c.a.store
	s.mu.Lock()
	defer s.mu.Unlock()
	_, rev, e := s.read()
	if e != nil {
		return e
	}
	if rev != p.rev {
		return errConflict
	}
	if e = c.a.importCloudLogs(p.logs, c.id); e != nil {
		return e
	}
	if p.state.Version != 0 {
		if _, e = s.saveLocked(p.state, p.rev); e != nil {
			return e
		}
	}
	return c.checkpoint(p.local)
}
func (c *cloudSync) copyForReview(book cloudBook, kind string) (string, error) {
	st, _, e := book.unpack()
	if e != nil {
		return "", e
	}
	data := []byte(encoded(st))
	hash := revision(data)
	name := "项目手记-" + kind + "-" + hash[:16] + ".json"
	path := filepath.Join(c.a.store.dir, name)
	if _, e = os.Stat(path); os.IsNotExist(e) {
		e = atomicWrite(path, data)
	}
	return hash, e
}

// Activity changes should not invalidate a decision about a project or note.
func reviewToken(b cloudBook) string {
	core := cloudBook{}
	for k, v := range b {
		if !strings.HasPrefix(k, "log/") {
			core[k] = v
		}
	}
	return revision([]byte(encoded(core)))
}
func (c *cloudSync) sync(ctx context.Context, resolve string) error {
	c.pending = nil
	if c.dav == nil || c.paused {
		return nil
	}
	d := c.dav
	l, e := c.local()
	if e != nil {
		return e
	}
	var heads [2]cloudHead
	var books [2]cloudBook
	for i := range 2 {
		h, err := d.head(ctx, i)
		if errors.Is(err, missingCloud) && l.Seen[i] == 0 {
			continue
		}
		if err != nil {
			return err
		}
		if h.Seq < l.Seen[i] || i == c.slot && h.Device != c.id {
			return errors.New("云端设备或版本异常，已停止覆盖")
		}
		if l.Seen[i] != h.Seq {
			c.a.store.indicator.transfer()
		}
		heads[i] = h
		l.Seen[i] = h.Seq
		books[i], e = d.readBook(ctx, i, h)
		if e != nil {
			return e
		}
	}
	if e = c.a.flush(); e != nil {
		return e
	}
	generation := c.a.store.indicator.version()
	logs, warnings := c.a.collectLogs(false)
	if len(warnings) > 0 {
		return errors.New("活动文件不完整，已暂停同步")
	}
	s := c.a.store
	s.mu.Lock()
	st, rev, e := s.read()
	s.mu.Unlock()
	if e != nil {
		return e
	}
	if e = requireFineTimelinePeers(st, heads, c.slot); e != nil {
		// Even if both devices already have local minutes, allow the capability
		// handshake without publishing either incompatible book.
		old := heads[c.slot]
		if old.Seq > 0 && old.Format < cloudFormatMinutes {
			if _, err := d.publish(ctx, c.slot, c.id, old, books[c.slot], time.Now()); err != nil {
				return err
			}
		}
		return e
	}
	st.History = nil
	if rev == "new" && len(l.Book) > 0 && l.Book["order"].Value != "[]" {
		return errors.New("本机主数据缺失，已阻止向云端传播删除")
	}
	cfg, _ := c.a.configSnapshot()
	if share, ok := cfg.SuggestionRules["shareMatches"]; !ok || share {
		attachMinuteMatches(logs, c.id, c.a.localVisionVotes())
	}
	now := cloudRecords(st, logs)
	// Only the collector owning a device may publish changes to its activity.
	for key := range now {
		if strings.HasPrefix(key, "log/") && !strings.HasPrefix(key, "log/"+c.id+"/") {
			delete(now, key)
		}
	}
	first := l.Book == nil
	if first && len(st.Projects) == 0 && len(st.Entries) == 0 && (books[0] != nil || books[1] != nil) && encoded(st.Settings) == encoded(emptyState().Settings) {
		delete(now, "settings")
	}
	current := cloudChanges(l.Book, now, c.slot)

	for _, i := range []int{c.slot, 1 - c.slot} {
		if books[i] == nil {
			continue
		}
		key := reviewToken(books[i])
		allow := resolve == key && resolve == c.conflict
		var conflict bool
		current, conflict = cloudMerge(current, books[i], c.slot, c.id, heads[i].Device, allow, first && i == c.slot)
		if conflict {
			if _, e = c.copyForReview(books[i], "坚果云冲突"); e != nil {
				return e
			}
			c.conflict = key
			return errors.New("有记录冲突。请在「同步副本」对比并合并，再确认冲突项")
		}
	}
	c.conflict = ""
	merged, remoteLogs, e := current.unpack()
	if e != nil {
		if books[1-c.slot] != nil {
			_, _ = c.copyForReview(books[1-c.slot], "坚果云待核对")
		}
		return errors.New("合并后记录关联不完整，请在同步副本中核对项目与记录")
	}
	l.Book = current
	for _, log := range logs {
		if remote, ok := remoteLogs[log.DeviceID]; ok && maps.Equal(cloudRecords(emptyState(), []AutoLog{log}), cloudRecords(emptyState(), []AutoLog{*remote})) {
			delete(remoteLogs, log.DeviceID)
		}
	}
	if !maps.Equal(current, books[c.slot]) {
		s.indicator.transfer()
	}
	p := &cloudPending{local: l, rev: rev, logs: remoteLogs}
	// Compare by logical keys, independent of disk partition/entry order.
	if !maps.Equal(cloudRecords(st, nil), cloudRecords(merged, nil)) {
		p.state = merged
		c.pending = p
		return nil
	}
	if e = c.apply(p); e != nil {
		return e
	}
	imageErr := c.images(ctx, &l)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	old := heads[c.slot]
	next, e := d.publish(ctx, c.slot, c.id, old, current, time.Now())
	if e != nil {
		return e
	}
	l.Seen[c.slot] = next.Seq
	if e = c.checkpoint(l); e != nil {
		return e
	}
	d.cleanup(ctx, c.slot, old, next)
	d.trimCache(1-c.slot, heads[1-c.slot])
	if imageErr != nil {
		return fmt.Errorf("文字已同步，图片待重试 · %w", imageErr)
	}
	c.sent = generation
	c.last = time.Now().Format("01-02 15:04:05")
	return nil
}
func (c *cloudSync) images(ctx context.Context, l *cloudLocal) error {
	if l.Images == nil {
		l.Images = map[string]bool{}
	}
	dir := filepath.Join(c.a.store.dir, "images")
	files, e := os.ReadDir(dir)
	if e != nil && !os.IsNotExist(e) {
		return e
	}
	for _, f := range files {
		n := f.Name()
		if !noteImageName.MatchString(n) || l.Images[n] || f.Type()&os.ModeSymlink != 0 {
			continue
		}
		b, err := os.ReadFile(filepath.Join(dir, n))
		if err != nil {
			return err
		}
		if !strings.HasPrefix(n, revision(b)+".") {
			return errors.New("图片校验失败")
		}
		if c.dav.usage.Up+int64(len(b)) > 390000000 {
			return errors.New("图片上传已接近月度限额，稍后重试")
		}
		c.a.store.indicator.transfer()
		name := imagePath(n)
		_, err = c.dav.readObject(ctx, "HEAD", name)
		if errors.Is(err, missingCloud) {
			err = c.dav.put(ctx, name, b)
		}
		if err != nil {
			return err
		}
		l.Images[n] = true
		if err = c.checkpoint(*l); err != nil {
			return err
		}
	}
	return nil
}
func (c *cloudSync) fetchImage(ctx context.Context, n string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !noteImageName.MatchString(n) || c.paused || c.dav == nil {
		return missingCloud
	}
	b, e := c.dav.get(ctx, imagePath(n))
	if e != nil {
		return e
	}
	if len(b) > noteImageLimit || !strings.HasPrefix(n, revision(b)+".") {
		return fmt.Errorf("图片校验失败")
	}
	dir := filepath.Join(c.a.store.dir, "images")
	if e = os.MkdirAll(dir, 0700); e != nil {
		return e
	}
	return atomicWrite(filepath.Join(dir, n), b)
}
