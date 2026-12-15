package main

import (
	"errors"
	"path/filepath"
	"time"
)

// Usage and recent checks stay on this device. Do not persist error text,
// account identifiers or document names in the activity list.
type cloudCheck struct {
	At              int64
	Trigger, Result string
	Up, Down        int64
}

func (u *cloudUsage) totals() (int64, int64) { return u.PriorUp + u.Up, u.PriorDown + u.Down }
func (u *cloudUsage) rollMonth(now time.Time) {
	month := now.Format("2006-01")
	if month == u.Month {
		return
	}
	u.PriorUp, u.PriorDown = u.totals()
	u.Month = month
	u.Up, u.Down = 0, 0
}
func (d *cloudDAV) saveUsage() error {
	return atomicWrite(filepath.Join(d.home, "usage.json"), []byte(encoded(d.usage)))
}

func (c *cloudSync) recordCheck(trigger string, up, down int64, err error) error {
	u := &c.dav.usage
	afterUp, afterDown := u.totals()
	check := cloudCheck{At: time.Now().Unix(), Trigger: trigger, Up: afterUp - up, Down: afterDown - down}
	switch {
	case errors.Is(err, errCloudOffline):
		check.Result = "离线"
	case err != nil && c.conflict != "":
		check.Result = "待核对"
	case err != nil:
		check.Result = "失败"
	case c.pending != nil:
		check.Result = "待合并"
	default:
		check.Result = "成功"
		u.LastSuccess = check.At
	}
	u.Recent = append([]cloudCheck{check}, u.Recent...)
	if len(u.Recent) > 12 {
		u.Recent = u.Recent[:12]
	}
	return c.dav.saveUsage()
}
