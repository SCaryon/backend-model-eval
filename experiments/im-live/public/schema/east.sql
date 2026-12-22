CREATE TABLE messages(
 team TEXT NOT NULL, room TEXT NOT NULL, seq INTEGER NOT NULL,
 request TEXT NOT NULL, body TEXT NOT NULL, recalled INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL, PRIMARY KEY(team,room,seq),
 UNIQUE(team,room,request), UNIQUE(team,revision)
);
