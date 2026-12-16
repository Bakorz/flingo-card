-- Testcontainers only: simulate the development role boundary on a fresh cluster.
CREATE ROLE flingocard_migrator LOGIN PASSWORD 'temporary-migrator';
CREATE ROLE flingocard_app LOGIN PASSWORD 'temporary-runtime';
ALTER SCHEMA public OWNER TO flingocard_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO flingocard_app;
ALTER DEFAULT PRIVILEGES FOR ROLE flingocard_migrator IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO flingocard_app;
ALTER DEFAULT PRIVILEGES FOR ROLE flingocard_migrator IN SCHEMA public
    GRANT USAGE ON SEQUENCES TO flingocard_app;
