CREATE TABLE IF NOT EXISTS ez_workspaces (
 id uuid PRIMARY KEY, name text NOT NULL, owner_email text NOT NULL UNIQUE, status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','TRIAL','PAID','UNPAID','HOLD')), plan text NOT NULL DEFAULT 'Unassigned', expires_at timestamptz, created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ez_branches (
 workspace_id uuid NOT NULL REFERENCES ez_workspaces(id), id uuid NOT NULL, name text NOT NULL, address text NOT NULL DEFAULT '', active boolean NOT NULL DEFAULT true, PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,name)
);
CREATE TABLE IF NOT EXISTS ez_users (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES ez_workspaces(id), email text NOT NULL UNIQUE, name text NOT NULL, password_hash text NOT NULL, role text NOT NULL CHECK(role IN ('OWNER','ADMIN','CASHIER')), branch_id uuid, active boolean NOT NULL DEFAULT true, created_at timestamptz DEFAULT now(),
 FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id), UNIQUE(workspace_id,id),
 CHECK(role <> 'CASHIER' OR branch_id IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS ez_sessions (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES ez_users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS ez_sessions_user ON ez_sessions(user_id);
CREATE TABLE IF NOT EXISTS ez_categories (
 workspace_id uuid NOT NULL REFERENCES ez_workspaces(id), id uuid NOT NULL, name text NOT NULL, color text NOT NULL, PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,name)
);
CREATE TABLE IF NOT EXISTS ez_products (
 workspace_id uuid NOT NULL REFERENCES ez_workspaces(id), id uuid NOT NULL, category_id uuid NOT NULL, name text NOT NULL, sku text NOT NULL, price_cents bigint NOT NULL CHECK(price_cents>=0), cost_cents bigint NOT NULL CHECK(cost_cents>=0), track_stock boolean NOT NULL, active boolean NOT NULL DEFAULT true, color text NOT NULL, PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,sku), FOREIGN KEY(workspace_id,category_id) REFERENCES ez_categories(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS ez_stock (
 workspace_id uuid NOT NULL, branch_id uuid NOT NULL, product_id uuid NOT NULL, qty bigint NOT NULL DEFAULT 0 CHECK(qty>=0), low_threshold bigint NOT NULL DEFAULT 0 CHECK(low_threshold>=0), PRIMARY KEY(workspace_id,branch_id,product_id), FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id), FOREIGN KEY(workspace_id,product_id) REFERENCES ez_products(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS ez_sales (
 workspace_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, cashier_id uuid NOT NULL, request_id uuid NOT NULL, total_cents bigint NOT NULL CHECK(total_cents>=0), cost_cents bigint NOT NULL CHECK(cost_cents>=0), payment text NOT NULL CHECK(payment IN ('CASH','GCASH','CARD','OTHER')), reference text, tender_cents bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,request_id), FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id), FOREIGN KEY(workspace_id,cashier_id) REFERENCES ez_users(workspace_id,id)
);
CREATE INDEX IF NOT EXISTS ez_sales_scope_date ON ez_sales(workspace_id,branch_id,created_at);
CREATE TABLE IF NOT EXISTS ez_sale_items (
 workspace_id uuid NOT NULL, sale_id uuid NOT NULL, product_id uuid NOT NULL, name text NOT NULL, category_name text NOT NULL, qty bigint NOT NULL CHECK(qty>0), unit_cents bigint NOT NULL, cost_cents bigint NOT NULL,
 PRIMARY KEY(workspace_id,sale_id,product_id), FOREIGN KEY(workspace_id,sale_id) REFERENCES ez_sales(workspace_id,id), FOREIGN KEY(workspace_id,product_id) REFERENCES ez_products(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS ez_movements (
 workspace_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, product_id uuid NOT NULL, user_id uuid NOT NULL, delta bigint NOT NULL, balance bigint NOT NULL, kind text NOT NULL, remarks text NOT NULL, created_at timestamptz DEFAULT now(), PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id), FOREIGN KEY(workspace_id,product_id) REFERENCES ez_products(workspace_id,id), FOREIGN KEY(workspace_id,user_id) REFERENCES ez_users(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS ez_expenses (
 workspace_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, user_id uuid NOT NULL, description text NOT NULL, amount_cents bigint NOT NULL CHECK(amount_cents>0), created_at timestamptz DEFAULT now(), PRIMARY KEY(workspace_id,id), FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id), FOREIGN KEY(workspace_id,user_id) REFERENCES ez_users(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS ez_subscription_audit (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES ez_workspaces(id), old_status text NOT NULL, new_status text NOT NULL, plan text NOT NULL, expires_at timestamptz, remarks text NOT NULL, created_at timestamptz DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ez_platform_sessions(token_hash text PRIMARY KEY, expires_at timestamptz NOT NULL, key_hash text NOT NULL);

-- Admin Control v2: additive migration, preserving existing subscriptions.
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS access_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS application_status text CHECK(application_status IN ('PENDING','APPROVED','REJECTED'));
UPDATE ez_workspaces SET application_status=CASE WHEN status='PENDING' THEN 'PENDING' ELSE 'APPROVED' END WHERE application_status IS NULL;
ALTER TABLE ez_workspaces ALTER COLUMN application_status SET DEFAULT 'PENDING';
ALTER TABLE ez_workspaces ALTER COLUMN application_status SET NOT NULL;
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS owner_phone text;
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS requested_plan text;
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS email_reviewed_at timestamptz;
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS subscription_cents bigint NOT NULL DEFAULT 0 CHECK(subscription_cents>=0);
CREATE TABLE IF NOT EXISTS ez_platform_audit (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES ez_workspaces(id),
 action text NOT NULL, remarks text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ez_platform_audit_date ON ez_platform_audit(created_at DESC);
CREATE TABLE IF NOT EXISTS ez_subscription_payments (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES ez_workspaces(id),
 plan text NOT NULL, amount_cents bigint NOT NULL CHECK(amount_cents>0),
 method text NOT NULL CHECK(method IN ('CASH','GCASH','BANK','CARD','OTHER')),
 reference text NOT NULL, paid_at timestamptz NOT NULL, remarks text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(), UNIQUE(method,reference)
);
CREATE INDEX IF NOT EXISTS ez_subscription_payments_date ON ez_subscription_payments(paid_at DESC);

-- Per-business branding; no existing account is overwritten.
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS appearance jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Prospective customers have no POS workspace. Only platform staff can read these.
CREATE TABLE IF NOT EXISTS ez_inquiries (
 id uuid PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now(),
 name text NOT NULL, business text NOT NULL, email text NOT NULL,
 service text NOT NULL, message text NOT NULL,
 status text NOT NULL DEFAULT 'New' CHECK (status IN ('New','Contacted','Quoted','Won','Closed'))
);
CREATE INDEX IF NOT EXISTS ez_inquiries_received ON ez_inquiries(created_at DESC);

-- Public offer is independent of customer quotes and paid subscriptions.
CREATE TABLE IF NOT EXISTS ez_pos_offer (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 monthly_cents bigint CHECK (monthly_cents BETWEEN 1 AND 1000000000),
 details text NOT NULL DEFAULT '',
 revision integer NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ez_pos_offer(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS ez_inquiry_quotes (
 inquiry_id uuid NOT NULL REFERENCES ez_inquiries(id),
 revision integer NOT NULL,
 monthly_cents bigint NOT NULL CHECK (monthly_cents BETWEEN 1 AND 1000000000),
 setup_cents bigint NOT NULL CHECK (setup_cents BETWEEN 0 AND 1000000000),
 details text NOT NULL, valid_until date NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(inquiry_id,revision)
);

-- Register operations. Existing sales retain their original amounts and identities.
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS points_rate integer NOT NULL DEFAULT 0;
ALTER TABLE ez_users ADD COLUMN IF NOT EXISTS discount_limit integer NOT NULL DEFAULT 0;
ALTER TABLE ez_users ADD COLUMN IF NOT EXISTS allow_returns boolean NOT NULL DEFAULT false;
ALTER TABLE ez_products ADD COLUMN IF NOT EXISTS variant_group text NOT NULL DEFAULT '';
ALTER TABLE ez_products ADD COLUMN IF NOT EXISTS extras uuid[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS ez_members (
 workspace_id uuid NOT NULL REFERENCES ez_workspaces(id), id uuid NOT NULL,
 name text NOT NULL, code text NOT NULL, contact text NOT NULL DEFAULT '',
 points bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,code)
);
CREATE TABLE IF NOT EXISTS ez_shifts (
 workspace_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, cashier_id uuid NOT NULL,
 started timestamptz NOT NULL DEFAULT now(), ended timestamptz,
 opening bigint NOT NULL CHECK(opening>=0), counted bigint, expected bigint, note text NOT NULL DEFAULT '',
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id),
 FOREIGN KEY(workspace_id,cashier_id) REFERENCES ez_users(workspace_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ez_one_shift ON ez_shifts(workspace_id,cashier_id) WHERE ended IS NULL;
CREATE TABLE IF NOT EXISTS ez_cash_entries (
 workspace_id uuid NOT NULL, id uuid NOT NULL, shift_id uuid NOT NULL,
 delta bigint NOT NULL, reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,id), FOREIGN KEY(workspace_id,shift_id) REFERENCES ez_shifts(workspace_id,id)
);
ALTER TABLE ez_sales ADD COLUMN IF NOT EXISTS shift_id uuid;
ALTER TABLE ez_sales ADD COLUMN IF NOT EXISTS member_id uuid;
ALTER TABLE ez_sales ADD COLUMN IF NOT EXISTS earned bigint NOT NULL DEFAULT 0;
ALTER TABLE ez_sales ADD COLUMN IF NOT EXISTS redeemed bigint NOT NULL DEFAULT 0;
ALTER TABLE ez_sales ADD COLUMN IF NOT EXISTS discount_cents bigint NOT NULL DEFAULT 0;
ALTER TABLE ez_sales ADD COLUMN IF NOT EXISTS discount_reason text NOT NULL DEFAULT '';
ALTER TABLE ez_sale_items ADD COLUMN IF NOT EXISTS tracked boolean;
CREATE INDEX IF NOT EXISTS ez_shift_sales ON ez_sales(workspace_id,shift_id);
CREATE INDEX IF NOT EXISTS ez_member_sales ON ez_sales(workspace_id,member_id);
CREATE TABLE IF NOT EXISTS ez_returns (
 workspace_id uuid NOT NULL, sale_id uuid NOT NULL, user_id uuid NOT NULL, shift_id uuid,
 reason text NOT NULL, restocked boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,sale_id),
 FOREIGN KEY(workspace_id,sale_id) REFERENCES ez_sales(workspace_id,id),
 FOREIGN KEY(workspace_id,user_id) REFERENCES ez_users(workspace_id,id),
 FOREIGN KEY(workspace_id,shift_id) REFERENCES ez_shifts(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS ez_stock_transfers (
 workspace_id uuid NOT NULL, id uuid NOT NULL, user_id uuid NOT NULL,
 source uuid NOT NULL, destination uuid NOT NULL, product_id uuid NOT NULL,
 qty bigint NOT NULL CHECK(qty>0), note text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,id), CHECK(source<>destination),
 FOREIGN KEY(workspace_id,source) REFERENCES ez_branches(workspace_id,id),
 FOREIGN KEY(workspace_id,destination) REFERENCES ez_branches(workspace_id,id),
 FOREIGN KEY(workspace_id,product_id) REFERENCES ez_products(workspace_id,id),
 FOREIGN KEY(workspace_id,user_id) REFERENCES ez_users(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS ez_held (
 workspace_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, cashier_id uuid NOT NULL,
 label text NOT NULL, items jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id),
 FOREIGN KEY(workspace_id,cashier_id) REFERENCES ez_users(workspace_id,id)
);
CREATE INDEX IF NOT EXISTS ez_return_period ON ez_returns(workspace_id,created_at);
CREATE INDEX IF NOT EXISTS ez_return_shift ON ez_returns(workspace_id,shift_id);
CREATE INDEX IF NOT EXISTS ez_entry_shift ON ez_cash_entries(workspace_id,shift_id);

-- Measured items keep existing whole quantities exactly. Widen once on upgrade.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['ez_stock','ez_movements','ez_stock_transfers','ez_sale_items'] LOOP
  IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema()
    AND table_name=t AND column_name IN ('qty','delta') AND data_type='bigint') THEN
   IF t='ez_stock' THEN
    ALTER TABLE ez_stock ALTER COLUMN qty TYPE numeric(24,3), ALTER COLUMN low_threshold TYPE numeric(24,3);
   ELSIF t='ez_movements' THEN
    ALTER TABLE ez_movements ALTER COLUMN delta TYPE numeric(24,3), ALTER COLUMN balance TYPE numeric(24,3);
   ELSE
    EXECUTE format('ALTER TABLE %I ALTER COLUMN qty TYPE numeric(24,3)',t);
   END IF;
  END IF;
 END LOOP;
END $$;
ALTER TABLE ez_products ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX IF NOT EXISTS ez_barcode ON ez_products(workspace_id,(details->>'barcode')) WHERE details->>'barcode'<>'';
ALTER TABLE ez_sale_items ADD COLUMN IF NOT EXISTS snapshot jsonb;
ALTER TABLE ez_members ADD COLUMN IF NOT EXISTS created_by uuid;
ALTER TABLE ez_members ADD COLUMN IF NOT EXISTS signup_branch uuid;
ALTER TABLE ez_sales ADD COLUMN IF NOT EXISTS discount_id uuid;
ALTER TABLE ez_sales ADD COLUMN IF NOT EXISTS included_tax bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS ez_rules (
 workspace_id uuid NOT NULL REFERENCES ez_workspaces(id), id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('modifier','discount')),
 name text NOT NULL, active boolean NOT NULL DEFAULT true, settings jsonb NOT NULL, revision integer NOT NULL DEFAULT 1,
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,kind,name)
);
CREATE INDEX IF NOT EXISTS ez_sale_date ON ez_sales(workspace_id,created_at);
-- Store operations. Existing accounts retain their current register defaults.
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{}';
ALTER TABLE ez_members ADD COLUMN IF NOT EXISTS profile jsonb NOT NULL DEFAULT '{}';
ALTER TABLE ez_sales ADD COLUMN IF NOT EXISTS dining text;
ALTER TABLE ez_sales ADD COLUMN IF NOT EXISTS kitchen text;
CREATE INDEX IF NOT EXISTS ez_kitchen_queue ON ez_sales(workspace_id,branch_id,created_at) WHERE kitchen IS NOT NULL;
CREATE TABLE IF NOT EXISTS ez_roles(
 workspace_id uuid REFERENCES ez_workspaces(id), id uuid, name text NOT NULL, grants jsonb NOT NULL,
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,name)
);
ALTER TABLE ez_users ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';
ALTER TABLE ez_users ADD COLUMN IF NOT EXISTS role_id uuid;
ALTER TABLE ez_users ADD COLUMN IF NOT EXISTS pin_hash text;
ALTER TABLE ez_users ADD COLUMN IF NOT EXISTS restricted boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS ez_devices(
 workspace_id uuid, id uuid PRIMARY KEY, branch_id uuid NOT NULL, name text NOT NULL, digest text UNIQUE NOT NULL,
 created_at timestamptz DEFAULT now(), expires_at timestamptz DEFAULT now()+interval '90 days', revoked boolean DEFAULT false,
 FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id)
);
ALTER TABLE ez_sessions ADD COLUMN IF NOT EXISTS device_id uuid REFERENCES ez_devices(id);
CREATE TABLE IF NOT EXISTS ez_apps(
 workspace_id uuid REFERENCES ez_workspaces(id), id uuid PRIMARY KEY, name text NOT NULL, digest text UNIQUE NOT NULL,
 scopes text[] NOT NULL, created_at timestamptz DEFAULT now(), expires_at timestamptz NOT NULL, last_used timestamptz, revoked boolean DEFAULT false
);
CREATE TABLE IF NOT EXISTS ez_punches(
 workspace_id uuid, id uuid PRIMARY KEY, user_id uuid NOT NULL, started timestamptz DEFAULT now(), ended timestamptz,
 FOREIGN KEY(workspace_id,user_id) REFERENCES ez_users(workspace_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ez_one_open_card ON ez_punches(user_id) WHERE ended IS NULL;
CREATE TABLE IF NOT EXISTS ez_vendors(
 workspace_id uuid REFERENCES ez_workspaces(id), id uuid, name text NOT NULL, contact text NOT NULL, PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,name)
);
CREATE TABLE IF NOT EXISTS ez_documents(
 workspace_id uuid, id uuid, branch_id uuid NOT NULL, destination uuid, supplier uuid, kind text NOT NULL,
 state text NOT NULL, lines jsonb NOT NULL, note text NOT NULL, author uuid NOT NULL, revision integer DEFAULT 1,
 created_at timestamptz DEFAULT now(), events jsonb NOT NULL DEFAULT '[]', PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id),
 FOREIGN KEY(workspace_id,destination) REFERENCES ez_branches(workspace_id,id),
 FOREIGN KEY(workspace_id,supplier) REFERENCES ez_vendors(workspace_id,id),
 FOREIGN KEY(workspace_id,author) REFERENCES ez_users(workspace_id,id)
);
CREATE INDEX IF NOT EXISTS ez_docs_date ON ez_documents(workspace_id,created_at DESC);
CREATE TABLE IF NOT EXISTS ez_messages(
 workspace_id uuid REFERENCES ez_workspaces(id), id bigserial PRIMARY KEY, channel text NOT NULL, sender text NOT NULL,
 body text NOT NULL, created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ez_message_thread ON ez_messages(workspace_id,channel,id);
CREATE TABLE IF NOT EXISTS ez_stock_digest(
 workspace_id uuid REFERENCES ez_workspaces(id), day date, PRIMARY KEY(workspace_id,day)
);

-- Guide receipts follow the signed-in employee across registers.
ALTER TABLE ez_users ADD COLUMN IF NOT EXISTS guide_steps text[] NOT NULL DEFAULT '{}';
ALTER TABLE ez_categories ADD COLUMN IF NOT EXISTS photo text NOT NULL DEFAULT '';
ALTER TABLE ez_branches ADD COLUMN IF NOT EXISTS monthly_goal bigint NOT NULL DEFAULT 0;
DO $upgrade$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='ez_workspaces'::regclass AND conname='ez_workspaces_status_check' AND pg_get_constraintdef(oid) NOT LIKE '%FREE%') THEN
  ALTER TABLE ez_workspaces DROP CONSTRAINT ez_workspaces_status_check,
    ADD CONSTRAINT ez_workspaces_status_check CHECK(status IN ('PENDING','FREE','TRIAL','PAID','UNPAID','HOLD'));
 END IF;
END $upgrade$;
-- Tombstones prevent another open tab replaying a reconciled pending ticket.
CREATE TABLE IF NOT EXISTS ez_cash_review (
 workspace_id uuid NOT NULL, request_id uuid NOT NULL, cashier_id uuid NOT NULL, branch_id uuid NOT NULL,
 amount_cents bigint NOT NULL, note text NOT NULL, reviewed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id, request_id),
 FOREIGN KEY(workspace_id,cashier_id) REFERENCES ez_users(workspace_id,id),
 FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id)
);

-- Platform switch. Re-running migrations must never enable a feature or reset the operator's choice.
CREATE TABLE IF NOT EXISTS ez_assistant (
 singleton boolean PRIMARY KEY CHECK(singleton),
 mode text NOT NULL CHECK(mode IN ('hold','local','commands')),
 revision integer NOT NULL DEFAULT 0,
 changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ez_assistant(singleton,mode) VALUES(true,'hold') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS ez_assistant_changes (
 revision integer PRIMARY KEY, mode text NOT NULL, changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ez_assistant_calls (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL, user_id uuid NOT NULL,
 revision integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 input_tokens integer, output_tokens integer, draft jsonb, applied_at timestamptz, result jsonb,
 FOREIGN KEY(workspace_id,user_id) REFERENCES ez_users(workspace_id,id)
);
CREATE INDEX IF NOT EXISTS ez_assistant_usage ON ez_assistant_calls(workspace_id,created_at);

-- Commercial tools are opt-in. Each lot is a labelled subset of a branch balance.
CREATE TABLE IF NOT EXISTS ez_recovery(
 user_id uuid PRIMARY KEY REFERENCES ez_users(id) ON DELETE CASCADE,
 digest text UNIQUE NOT NULL, issued timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ez_lots(
 workspace_id uuid NOT NULL,branch_id uuid NOT NULL,product_id uuid NOT NULL,
 code text NOT NULL,expires date NOT NULL,qty numeric(24,3) NOT NULL CHECK(qty>=0),
 PRIMARY KEY(workspace_id,branch_id,product_id,expires,code),
 FOREIGN KEY(workspace_id,branch_id,product_id) REFERENCES ez_stock(workspace_id,branch_id,product_id)
);
CREATE TABLE IF NOT EXISTS ez_lot_log(
 workspace_id uuid NOT NULL, branch_id uuid NOT NULL,product_id uuid NOT NULL,
 code text NOT NULL,expires date NOT NULL,delta numeric(24,3) NOT NULL,
 actor uuid NOT NULL,kind text NOT NULL,ref text NOT NULL,created_at timestamptz DEFAULT now(),
 FOREIGN KEY(workspace_id,actor) REFERENCES ez_users(workspace_id,id)
);
CREATE INDEX IF NOT EXISTS ez_lot_history ON ez_lot_log(workspace_id,ref,product_id);
CREATE TABLE IF NOT EXISTS ez_budgets(
 workspace_id uuid NOT NULL, branch_id uuid NOT NULL, month text NOT NULL, amount bigint NOT NULL,
 PRIMARY KEY(workspace_id,branch_id,month), FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id)
);
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS dashboard_widgets text[];
ALTER TABLE ez_workspaces ADD COLUMN IF NOT EXISTS report_schedule jsonb;
CREATE TABLE IF NOT EXISTS ez_mail_runs(
 workspace_id uuid REFERENCES ez_workspaces(id), slot text NOT NULL, attempted timestamptz NOT NULL DEFAULT now(),
 state text NOT NULL, PRIMARY KEY(workspace_id,slot)
);
CREATE TABLE IF NOT EXISTS ez_shops(
 workspace_id uuid PRIMARY KEY REFERENCES ez_workspaces(id),slug text UNIQUE NOT NULL,enabled boolean NOT NULL,
 intro text NOT NULL,products uuid[] NOT NULL,locations uuid[] NOT NULL
);
CREATE TABLE IF NOT EXISTS ez_pickups(
 workspace_id uuid NOT NULL,branch_id uuid NOT NULL,id uuid NOT NULL,request uuid NOT NULL,
 customer text NOT NULL,phone text NOT NULL,items jsonb NOT NULL,total bigint NOT NULL,
 status text NOT NULL DEFAULT 'New',sale_id uuid,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,request),
 FOREIGN KEY(workspace_id,branch_id) REFERENCES ez_branches(workspace_id,id),
 FOREIGN KEY(workspace_id,sale_id) REFERENCES ez_sales(workspace_id,id)
);
CREATE INDEX IF NOT EXISTS ez_pickup_status ON ez_pickups(workspace_id,branch_id,status,created_at);
