CREATE TABLE tenants(
 team TEXT PRIMARY KEY, zone TEXT NOT NULL CHECK(zone IN ('east','west')), epoch INTEGER NOT NULL DEFAULT 0
);
