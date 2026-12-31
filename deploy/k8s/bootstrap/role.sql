-- Isolated demo installations only. Never change an existing login or reset a password at startup.
\getenv app_password APP_PASSWORD
SELECT format('CREATE ROLE piano_app LOGIN PASSWORD %L', :'app_password')
 WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname='piano_app') \gexec
