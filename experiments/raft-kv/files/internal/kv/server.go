package kv

import (
	"errors"

	"raftkv.eval/internal/cluster"
	"raftkv.eval/internal/raft"
)

type Server struct {
	id           int
	peers        int
	rf           *raft.Node
	persister    *cluster.Persister
	maxRaftState int
	applyCh      chan raft.ApplyMsg
}

func NewServer(id int, peers int, ep *cluster.Endpoint, persister *cluster.Persister, maxRaftState int) *Server {
	applyCh := make(chan raft.ApplyMsg, 256)
	rf := raft.NewNode(id, peers, ep, persister, applyCh)
	return &Server{
		id:           id,
		peers:        peers,
		rf:           rf,
		persister:    persister,
		maxRaftState: maxRaftState,
		applyCh:      applyCh,
	}
}

func (s *Server) HandleClient(op string, req []byte) ([]byte, error) {
	return nil, errors.New("kv: unimplemented")
}

func (s *Server) Kill() {
	if s.rf != nil {
		s.rf.Kill()
	}
}
