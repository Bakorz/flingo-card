#!/usr/bin/env bash
set -euo pipefail

psql -X --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<'SQL'
\getenv migrator_password SPRING_FLYWAY_PASSWORD
\getenv app_password SPRING_DATASOURCE_PASSWORD
CREATE ROLE flingocard_migrator LOGIN PASSWORD :'migrator_password';
CREATE ROLE flingocard_app LOGIN PASSWORD :'app_password';
CREATE DATABASE flingocard OWNER flingocard_migrator ENCODING 'UTF8' TEMPLATE template0;

REVOKE ALL ON DATABASE flingocard FROM PUBLIC;
GRANT CONNECT ON DATABASE flingocard TO flingocard_app;
\connect flingocard
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO flingocard_app;

ALTER DEFAULT PRIVILEGES FOR ROLE flingocard_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO flingocard_app;
ALTER DEFAULT PRIVILEGES FOR ROLE flingocard_migrator IN SCHEMA public
  GRANT USAGE ON SEQUENCES TO flingocard_app;
SQL
