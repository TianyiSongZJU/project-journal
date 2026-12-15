package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"time"
)

const davRoot = "https://dav.jianguoyun.com/dav/ProjectJournal-v1/"

var cloudName = regexp.MustCompile("^[a-zA-Z0-9_.-]+$")
var missingCloud = errors.New("云端文件缺失，请检查坚果云回收站")

type cloudUsage struct {
	Month                           string
	Up, Down                        int64
	Requests                        []int64
	PriorUp, PriorDown, LastSuccess int64
	Recent                          []cloudCheck
}
type cloudAuth struct{ Email, Password, Key string }
type cloudDAV struct {
	dirs       map[string]bool
	root, home string
	auth       cloudAuth
	aead       cipher.AEAD
	client     *http.Client
	usage      cloudUsage
}

func newDAV(home string, auth cloudAuth) (*cloudDAV, error) {
	key, e := hex.DecodeString(auth.Key)
	if e != nil || len(key) != 32 {
		return nil, errors.New("需要首台电脑的 64 位配对密钥")
	}
	block, e := aes.NewCipher(key)
	if e != nil {
		return nil, e
	}
	box, e := cipher.NewGCMWithRandomNonce(block)
	if e != nil {
		return nil, e
	}
	d := &cloudDAV{home: home, root: davRoot, auth: auth, aead: box, client: &http.Client{Timeout: 25 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	b, e := os.ReadFile(filepath.Join(home, "usage.json"))
	if e == nil {
		e = json.Unmarshal(b, &d.usage)
	}
	if e != nil && !os.IsNotExist(e) {
		return nil, e
	}
	return d, nil
}
func randomKey() string { b := make([]byte, 32); rand.Read(b); return hex.EncodeToString(b) }
func (d *cloudDAV) meter(up, down int64, request bool) error {
	now := time.Now()
	u := &d.usage
	u.rollMonth(now)
	for len(u.Requests) > 0 && u.Requests[0] <= now.Unix()-1800 {
		u.Requests = u.Requests[1:]
	}
	if request {
		if len(u.Requests) >= 210 {
			return errors.New("本机请求较多，稍后自动重试")
		}
		if u.Up+up > 440000000 || u.Down >= 1350000000 {
			return errors.New("本机本月同步预算已用完，待同步内容仍保存在本地")
		}
		u.Requests = append(u.Requests, now.Unix())
	}
	u.Up += up
	u.Down += down
	return d.saveUsage()
}
func (d *cloudDAV) request(ctx context.Context, method, name string, data []byte) ([]byte, error) {
	if !(method == "MKCOL" && name == "") && !validCloudPath(name) {
		return nil, errors.New("云端文件名无效")
	}
	req, e := http.NewRequestWithContext(ctx, method, d.root+name, bytes.NewReader(data))
	if e != nil {
		return nil, e
	}
	req.SetBasicAuth(d.auth.Email, d.auth.Password)
	if method == "PUT" {
		req.Header.Set("Content-Type", "application/octet-stream")
	}
	if e = d.meter(int64(len(data)), 0, true); e != nil {
		return nil, e
	}
	res, e := d.client.Do(req)
	if e != nil {
		return nil, errCloudOffline
	}
	defer res.Body.Close()
	if res.StatusCode == 404 {
		return nil, missingCloud
	}
	if method == "MKCOL" && res.StatusCode == 405 {
		return nil, nil
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, fmt.Errorf("坚果云返回 %d，请检查应用密码、权限或流量", res.StatusCode)
	}
	limit := min(int64(64<<20), 1350000000-d.usage.Down)
	b, e := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err := d.meter(0, int64(len(b)), false); err != nil {
		return nil, err
	}
	if int64(len(b)) > limit {
		return nil, errors.New("云端文件超出本机下载预算或大小限制")
	}
	return b, e
}
func packCloud(data []byte) []byte {
	var buf bytes.Buffer
	z := gzip.NewWriter(&buf)
	z.Write(data)
	z.Close()
	return buf.Bytes()
}
func (d *cloudDAV) put(ctx context.Context, name string, data []byte) error {
	if len(data) > 128<<20 {
		return errors.New("同步文件过大")
	}
	if err := d.ensureParents(ctx, name); err != nil {
		return err
	}
	sealed := d.aead.Seal(nil, nil, packCloud(data), []byte(path.Base(name)))
	if len(sealed) > 64<<20 {
		return errors.New("压缩包超限")
	}
	_, e := d.request(ctx, "PUT", name, sealed)
	if e != nil {
		d.dirs = nil
	}
	return e
}
func (d *cloudDAV) get(ctx context.Context, name string) ([]byte, error) {
	raw, e := d.readObject(ctx, "GET", name)
	if e != nil {
		return nil, e
	}
	b, e := d.aead.Open(nil, nil, raw, []byte(path.Base(name)))
	if e != nil {
		return nil, errors.New("配对密钥不匹配或云端数据受损，已停止同步")
	}
	z, e := gzip.NewReader(bytes.NewReader(b))
	if e != nil {
		return nil, e
	}
	defer z.Close()
	plain, e := io.ReadAll(io.LimitReader(z, (128<<20)+1))
	if len(plain) > 128<<20 {
		return nil, errors.New("解压超限")
	}
	return plain, e
}
