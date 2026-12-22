CREATE TABLE archive(
 owner TEXT NOT NULL, thread TEXT NOT NULL, position INTEGER NOT NULL,
 client_ref TEXT NOT NULL, payload TEXT NOT NULL, change_no INTEGER NOT NULL,
 PRIMARY KEY(owner,thread,position), UNIQUE(owner,thread,client_ref), UNIQUE(owner,change_no)
);
CREATE TABLE retractions(
 owner TEXT NOT NULL, thread TEXT NOT NULL, position INTEGER NOT NULL,
 PRIMARY KEY(owner,thread,position), FOREIGN KEY(owner,thread,position) REFERENCES archive(owner,thread,position)
);
