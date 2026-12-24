-- Inicialización de PostgreSQL 18 para SIG Clínica Santa Lucía
-- Crea la base de datos de pruebas y el rol de solo lectura para el Asistente IA / BI.

CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

-- Base separada para pruebas de integración (Jest + Supertest)
SELECT 'CREATE DATABASE sig_clinica_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'sig_clinica_test')\gexec

-- Rol dedicado de solo lectura para consultas verificables de IA y BI (sin permisos de escritura)
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'sig_ai_readonly') THEN
    CREATE ROLE sig_ai_readonly LOGIN PASSWORD 'sig_ai_readonly_change_me';
  END IF;
END
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE sig_clinica TO sig_ai_readonly;
GRANT USAGE ON SCHEMA public TO sig_ai_readonly;
ALTER ROLE sig_ai_readonly SET statement_timeout = '5s';
ALTER ROLE sig_ai_readonly SET default_transaction_read_only = on;
