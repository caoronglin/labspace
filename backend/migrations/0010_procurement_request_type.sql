ALTER TABLE labspace.lab_procurement_requests
 ADD COLUMN request_type text NOT NULL DEFAULT 'purchase' CHECK(request_type IN ('purchase','reimbursement'));
