-- =============================================================================
-- Gunode — Initial Login Accounts Seed (Clean State, No Dummy Network Data)
-- Default password for all accounts: password123
-- =============================================================================

BEGIN;

INSERT INTO users (name, username, email, password, role)
VALUES
    ('Administrator', 'admin',    'admin@gunode.local',    '$2y$12$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'admin'),
    ('Operator NOC',  'operator', 'operator@gunode.local', '$2y$12$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'operator'),
    ('Viewer',        'viewer',   'viewer@gunode.local',   '$2y$12$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'viewer')
ON CONFLICT (username) DO NOTHING;

COMMIT;
