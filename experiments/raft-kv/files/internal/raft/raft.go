package raft

import "raftkv.eval/internal/cluster"

type ApplyMsg struct {
	CommandValid  bool
	Command       []byte
	CommandIndex  int
	CommandTerm   int
	SnapshotValid bool
	Snapshot      []byte
	SnapshotIndex int
	SnapshotTerm  int
}

type Node struct {
	id        int
	peers     int
	ep        *cluster.Endpoint
	persister *cluster.Persister
	applyCh   chan<- ApplyMsg
}

func NewNode(id int, peers int, ep *cluster.Endpoint, persister *cluster.Persister, applyCh chan<- ApplyMsg) *Node {
	// TODO: implement full Raft consensus, persistence recovery, log compaction & snapshot installation.
	return &Node{id: id, peers: peers, ep: ep, persister: persister, applyCh: applyCh}
}

func (n *Node) Propose(cmd []byte) (index int, term int, isLeader bool) {
	return 0, 0, false
}

func (n *Node) Compact(index int, snapshot []byte) {}

func (n *Node) Status() (term int, isLeader bool) {
	return 0, false
}

func (n *Node) Kill() {
	if n.ep != nil {
		n.ep.Close()
	}
}
