package contract

type UndoRequest struct {
	Room         string
	Device       string
	Ticket       string
	TargetDevice string
	TargetTicket string
}
