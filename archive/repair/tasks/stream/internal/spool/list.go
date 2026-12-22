package spool

import "atelier/stream/internal/contract"

type Work struct {
	Payload contract.Message
	Future  *contract.Promise
}

type waiting struct {
	head *cell
	tail *cell
	size int
}

type cell struct {
	job  *Work
	next *cell
}

func (q *waiting) push(t *Work) {
	c := &cell{job: t}
	if q.tail != nil {
		q.tail.next = c
	} else {
		q.head = c
	}
	q.tail = c
	q.size++
}

func (q *waiting) pop(occupied map[string]*Work) *Work {
	var prev *cell
	for c := q.head; c != nil; c = c.next {
		if occupied[c.job.Payload.Tenant] != nil {
			prev = c
			continue
		}
		if prev == nil {
			q.head = c.next
		} else {
			prev.next = c.next
		}
		if c == q.tail {
			q.tail = prev
		}
		c.next = nil
		q.size--
		return c.job
	}
	return nil
}
