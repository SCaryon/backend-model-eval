package delivery

import (
	"fmt"
	"testing"
	"time"
)

func merchantLedger() *Snapshot {
	s := &Snapshot{ResumedAt: 20 * time.Second, ObservedThrough: 200 * time.Second}
	for i := 0; i < 120; i++ {
		s.Events = append(s.Events, Receipt{
			fmt.Sprintf("receipt-%d", i+1), fmt.Sprintf("O-%04d", i+1), fmt.Sprintf("M%02d", i/10+1), 50 * time.Second,
		})
	}
	s.Events[119].At = 80 * time.Second
	return s
}

func TestR03(t *testing.T) {
	for _, c := range []struct {
		name   string
		change func(*Snapshot)
		want   Decision
	}{
		{"第80秒踩线", func(s *Snapshot) {}, Decision{"通过", 120, ""}},
		{"全部拒绝", func(s *Snapshot) { s.Events = nil }, Decision{"观察期内未收到", 0, "O-0001"}},
		{"第86秒补齐", func(s *Snapshot) { s.Events[119].At = 86 * time.Second }, Decision{"迟到", 119, "O-0120"}},
		{"晚一纳秒", func(s *Snapshot) { s.Events[119].At++ }, Decision{"迟到", 119, "O-0120"}},
		{"重复采集", func(s *Snapshot) { s.Events = append(s.Events, s.Events[119]) }, Decision{"通过", 120, ""}},
		{"多一笔真实履约", func(s *Snapshot) {
			s.Events = append(s.Events, Receipt{"new", "O-0120", "M12", 80 * time.Second})
		}, Decision{"重复生效", 120, "O-0120"}},
		{"观察期重复履约", func(s *Snapshot) {
			s.Events = append(s.Events, Receipt{"another", "O-0001", "M01", 200 * time.Second})
		}, Decision{"重复生效", 120, "O-0001"}},
		{"错商家", func(s *Snapshot) { s.Events[119].Merchant = "M01" }, Decision{"订单、商家或时点错误", 119, "O-0120"}},
		{"同一流水内容冲突", func(s *Snapshot) { s.Events[119].EffectID = s.Events[0].EffectID }, Decision{Status: "待复核"}},
		{"观察期不完整", func(s *Snapshot) { s.ObservedThrough-- }, Decision{Status: "待复核"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			s := merchantLedger()
			c.change(s)
			if got := R03(s); got != c.want {
				t.Fatalf("got %+v, want %+v", got, c.want)
			}
		})
	}
	t.Run("缺失快照", func(t *testing.T) {
		if R03(nil).Status != "待复核" {
			t.Fatal("missing evidence must not be scored")
		}
	})
}
