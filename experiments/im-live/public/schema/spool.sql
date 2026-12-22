CREATE TABLE scheduled(
 team TEXT NOT NULL, room TEXT NOT NULL, request TEXT NOT NULL, body TEXT NOT NULL,
 delivered INTEGER, PRIMARY KEY(team,room,request)
);
