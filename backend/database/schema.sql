-- 1. Offices (replaces hardcoded frontend offices.tsx)
CREATE TABLE IF NOT EXISTS offices (
  office_id VARCHAR(50) PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  address TEXT NOT NULL,
  region VARCHAR(100) NOT NULL,
  -- Filled on demand the first time an office appears on a claim (see officeGeocode.ts)
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION
);

-- Existing databases created before lat/lng existed
ALTER TABLE offices ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE offices ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;

-- 2. Employees (accounts, login, dashboard stats & form auto-fill)
CREATE TABLE IF NOT EXISTS employees (
  employee_id SERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  name VARCHAR(150) NOT NULL,
  password_hash TEXT NOT NULL,
  home_address TEXT,
  home_address_place_id VARCHAR(255),
  office_id VARCHAR(50) REFERENCES offices(office_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Claims (only passing claims are inserted here)
CREATE TABLE IF NOT EXISTS claims (
  claim_id SERIAL PRIMARY KEY,
  employee_id INT REFERENCES employees(employee_id) ON DELETE CASCADE,
  employee_name_snapshot VARCHAR(150), -- keeps name if unauthenticated or for audit
  office_id VARCHAR(50) REFERENCES offices(office_id) ON DELETE SET NULL,
  travel_date DATE NOT NULL,
  departure_time TIME,
  business_purpose TEXT NOT NULL,
  claimed_distance_km NUMERIC(8, 2) NOT NULL,
  odometer_distance_km NUMERIC(8, 2) NOT NULL,
  total_driven_km NUMERIC(8, 2),
  reimbursable_distance_km NUMERIC(8, 2),
  reimbursement_rate NUMERIC(6, 2) NOT NULL DEFAULT 0.70,
  reimbursement_amount NUMERIC(10, 2),
  distance_check_status VARCHAR(20) NOT NULL,
  distance_check_message TEXT,
  routes_source VARCHAR(20) NOT NULL DEFAULT 'google',
  flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'Approved',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Claim Stops (ordered stops + calculated leg results)
CREATE TABLE IF NOT EXISTS claim_stops (
  stop_id SERIAL PRIMARY KEY,
  claim_id INT NOT NULL REFERENCES claims(claim_id) ON DELETE CASCADE,
  stop_order INT NOT NULL,
  location_type VARCHAR(30) NOT NULL,
  location TEXT NOT NULL, -- resolved address
  place_id VARCHAR(255),
  manual_entry BOOLEAN NOT NULL DEFAULT FALSE,
  manual_note TEXT,
  departure_time TIME,
  leg_distance_km NUMERIC(8, 2),      -- distance from this stop to the next
  leg_reimbursable_km NUMERIC(8, 2),  -- reimbursable km for this leg
  leg_reason TEXT                     -- rule engine explanation
);

CREATE INDEX IF NOT EXISTS idx_claims_employee_date ON claims(employee_id, travel_date);
CREATE INDEX IF NOT EXISTS idx_claim_stops_claim_order ON claim_stops(claim_id, stop_order);

-- Seed WorkSafeBC Offices
INSERT INTO offices (office_id, name, address, region) VALUES
  ('abbotsford', 'Abbotsford', '2774 Trethewey Street, Abbotsford, B.C.', 'Lower Mainland'),
  ('burnaby', 'Burnaby', 'Sperling Plaza, 450 - 6450 Roberts Street, Burnaby, B.C.', 'Lower Mainland'),
  ('port-moody', 'Port Moody', '210 - 220 Brew Street, Port Moody, B.C.', 'Lower Mainland'),
  ('surrey', 'Surrey', 'Panorama Office Park, 100 - 5500 152 Street, Surrey, B.C.', 'Lower Mainland'),
  ('richmond', 'Vancouver - Richmond (Head office)', 'Main Building, 6951 Westminster Highway, Richmond, B.C.', 'Lower Mainland'),
  ('courtenay', 'Courtenay', '801 30th Street, Courtenay, B.C.', 'Vancouver Island'),
  ('nanaimo', 'Nanaimo', '4980 Wills Road, Nanaimo, B.C.', 'Vancouver Island'),
  ('victoria', 'Victoria', '4514 Chatterton Way, Victoria, B.C.', 'Vancouver Island'),
  ('kamloops', 'Kamloops', '321 Battle Street, Kamloops, B.C.', 'B.C. Interior'),
  ('kelowna', 'Kelowna', '2300 Leckie Road, Kelowna, B.C.', 'B.C. Interior'),
  ('nelson', 'Nelson', '524 Kootenay Street, Nelson, B.C.', 'B.C. Interior'),
  ('fort-st-john', 'Fort St. John', '9924 107th Avenue, Fort St. John, B.C.', 'B.C. North'),
  ('prince-george', 'Prince George', '1066 Vancouver Street, Prince George, B.C.', 'B.C. North'),
  ('terrace', 'Terrace', '4450 Lakelse Avenue, Terrace, B.C.', 'B.C. North')
ON CONFLICT (office_id) DO NOTHING;
