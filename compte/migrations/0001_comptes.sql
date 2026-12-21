CREATE TABLE comptes (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, cree INTEGER NOT NULL);
-- Codes à usage unique : seule l'empreinte est gardée, liée à la demande de l'appareil qui l'a faite.
CREATE TABLE codes (demande TEXT PRIMARY KEY, email TEXT NOT NULL, empreinte TEXT NOT NULL, fin INTEGER NOT NULL, essais INTEGER NOT NULL DEFAULT 0);
-- Appareils connectés : seule l'empreinte du jeton est gardée.
CREATE TABLE sessions (empreinte TEXT PRIMARY KEY, compte TEXT NOT NULL, vue INTEGER NOT NULL);
CREATE INDEX sessions_compte ON sessions (compte);
CREATE TABLE documents (compte TEXT PRIMARY KEY, version INTEGER NOT NULL, contenu TEXT NOT NULL);
CREATE TABLE limites (cle TEXT PRIMARY KEY, n INTEGER NOT NULL, fin INTEGER NOT NULL);
