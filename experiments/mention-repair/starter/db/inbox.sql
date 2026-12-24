-- Managed by the platform. The feed remains available across rolling upgrades.
CREATE TABLE watched (
    room text NOT NULL, member text NOT NULL, direct boolean NOT NULL,
    PRIMARY KEY (room,member)
);
CREATE TABLE deliveries (
    room text NOT NULL, pos bigint NOT NULL, kind text NOT NULL,
    post text NOT NULL DEFAULT '', parent text NOT NULL DEFAULT '',
    actor text NOT NULL DEFAULT '', target text NOT NULL DEFAULT '',
    seen bigint NOT NULL DEFAULT 0, PRIMARY KEY(room,pos)
);
CREATE TABLE offsets (
    room text PRIMARY KEY, upto bigint NOT NULL DEFAULT 0, state jsonb
);
CREATE TABLE inbox (
    room text NOT NULL, member text NOT NULL, pos bigint NOT NULL, post text NOT NULL,
    parent text NOT NULL, tagged boolean NOT NULL,
    PRIMARY KEY (room,member,pos), UNIQUE(room,member,post)
);
CREATE INDEX inbox_owner ON inbox(member,room,pos);
CREATE SCHEMA extension AUTHORIZATION inbox_worker;
GRANT SELECT ON watched,deliveries,channels,channelmembers TO inbox_worker;
GRANT SELECT,INSERT,UPDATE,DELETE ON offsets,inbox TO inbox_worker;
GRANT UPDATE (msgcount,mentioncount,msgcountroot,mentioncountroot) ON channelmembers TO inbox_worker;
