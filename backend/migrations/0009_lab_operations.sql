ALTER TABLE labspace.labops_resources ADD COLUMN verified boolean NOT NULL DEFAULT false;
ALTER TABLE labspace.labops_resources ADD COLUMN requires_training boolean NOT NULL DEFAULT false;
ALTER TABLE labspace.labops_resources ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE labspace.labops_bookings ADD COLUMN research_project_id text REFERENCES labspace.research_hubs(project_id) ON DELETE RESTRICT;
ALTER TABLE labspace.labops_inventory_items ADD COLUMN batch text NOT NULL DEFAULT '';
ALTER TABLE labspace.labops_inventory_items ADD COLUMN expires_on date;
ALTER TABLE labspace.labops_inventory_items ADD CONSTRAINT labops_stock_nonnegative CHECK(quantity>=0 AND low_threshold>=0 AND quantity<'Infinity'::numeric AND low_threshold<'Infinity'::numeric) NOT VALID;
ALTER TABLE labspace.labops_supply_requests ADD COLUMN research_project_id text REFERENCES labspace.research_hubs(project_id) ON DELETE RESTRICT;

CREATE TABLE labspace.lab_resource_qualifications (
    resource_id text NOT NULL REFERENCES labspace.labops_resources(id) ON DELETE RESTRICT,
    user_id text NOT NULL,
    valid_until date,
    evidence text NOT NULL,
    verifier text NOT NULL,
    verified_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(resource_id,user_id)
);
CREATE TABLE labspace.lab_resource_maintenance (
    id text PRIMARY KEY,
    resource_id text NOT NULL REFERENCES labspace.labops_resources(id) ON DELETE RESTRICT,
    start_at timestamptz NOT NULL,
    end_at timestamptz NOT NULL CHECK(end_at>start_at),
    reason text NOT NULL,
    owner text NOT NULL,
    state text NOT NULL DEFAULT 'scheduled' CHECK(state IN ('scheduled','completed','cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lab_resource_maintenance_interval ON labspace.lab_resource_maintenance(resource_id,start_at,end_at) WHERE state='scheduled';

CREATE TABLE labspace.lab_budget_accounts (
    id text PRIMARY KEY,
    name text NOT NULL,
    project_id text REFERENCES labspace.research_hubs(project_id) ON DELETE RESTRICT,
    ceiling numeric(14,2) NOT NULL CHECK(ceiling>=0),
    fiscal_year integer NOT NULL CHECK(fiscal_year BETWEEN 2000 AND 2200),
    active boolean NOT NULL DEFAULT true,
    owner text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE labspace.lab_procurement_requests (
    id text PRIMARY KEY,
    budget_id text NOT NULL REFERENCES labspace.lab_budget_accounts(id) ON DELETE RESTRICT,
    owner text NOT NULL,
    title text NOT NULL,
    purpose text NOT NULL,
    amount numeric(14,2) NOT NULL CHECK(amount>0),
    due_date date,
    state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected','recorded','cancelled')),
    approver text,
    feedback text NOT NULL DEFAULT '',
    invoice_ref text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lab_procurement_budget_state_idx ON labspace.lab_procurement_requests(budget_id,state);
CREATE INDEX lab_procurement_owner_idx ON labspace.lab_procurement_requests(owner,created_at DESC);

CREATE TABLE labspace.lab_duties (
    id text PRIMARY KEY,
    title text NOT NULL,
    category text NOT NULL CHECK(category IN ('cleaning','safety','equipment','onboarding','other')),
    assigned_to text NOT NULL,
    issuer text NOT NULL,
    due_date date NOT NULL,
    description text NOT NULL DEFAULT '',
    feedback text NOT NULL DEFAULT '',
    state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','done','cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lab_duties_user_date ON labspace.lab_duties(assigned_to,due_date);

CREATE TABLE labspace.lab_notices (
    id bigserial PRIMARY KEY,
    user_id text NOT NULL,
    category text NOT NULL,
    event_key text NOT NULL,
    title text NOT NULL,
    body text NOT NULL DEFAULT '',
    location text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz,
    UNIQUE(user_id,event_key)
);
CREATE INDEX lab_notices_user ON labspace.lab_notices(user_id,id DESC);
