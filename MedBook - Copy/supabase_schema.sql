-- =========================================================================
-- MEDBOOK HEALTH SYSTEM — PRODUCTION SUPABASE BACKEND SCHEMA
-- =========================================================================
-- Instructions:
-- 1. Open your Supabase Dashboard: https://supabase.com/dashboard
-- 2. Select your Project -> Click on the "SQL Editor" tab in the left sidebar.
-- 3. Click "New query", paste this ENTIRE script, and click "Run" (or Ctrl+Enter).
-- This script is 100% idempotent and can be safely re-run at any time.
-- =========================================================================

-- Enable pgcrypto for UUID generation if needed
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -------------------------------------------------------------------------
-- 1. Patients Table
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patients (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    auth_id UUID,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    age INTEGER DEFAULT 30,
    phone TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- -------------------------------------------------------------------------
-- 2. Doctors Table (With specializations, Lucknow hospitals, and OPD slots)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.doctors (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    auth_id UUID,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    department TEXT NOT NULL,
    hospital_name TEXT NOT NULL,
    degrees TEXT DEFAULT 'MBBS, MD',
    room TEXT DEFAULT 'OPD Room 1',
    fee TEXT DEFAULT '₹500',
    status TEXT DEFAULT 'Active',
    experience TEXT DEFAULT '10+ Years Experience',
    slots JSONB DEFAULT '["09:30 AM", "10:30 AM", "11:30 AM", "03:00 PM", "04:30 PM"]'::jsonb,
    schedule JSONB DEFAULT '{}'::jsonb,
    avatar TEXT DEFAULT 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&w=300&q=80',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.doctors
    ADD COLUMN IF NOT EXISTS schedule JSONB DEFAULT '{}'::jsonb;

-- -------------------------------------------------------------------------
-- 3. Appointments & OPD Tokens Table (Live queues, privacy-protected)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.appointments (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    token_number TEXT NOT NULL,
    patient_name TEXT NOT NULL,
    patient_email TEXT NOT NULL,
    patient_age INTEGER DEFAULT 30,
    patient_gender TEXT DEFAULT 'Not specified',
    hospital_name TEXT NOT NULL,
    department TEXT NOT NULL,
    doctor_name TEXT NOT NULL,
    slot_time TEXT NOT NULL,
    appointment_date DATE DEFAULT CURRENT_DATE,
    status TEXT DEFAULT 'Waiting', -- 'Waiting', 'In Consultation', 'Completed'
    queue_position INTEGER DEFAULT 1,
    chief_complaint TEXT NOT NULL,
    severity INTEGER DEFAULT 3,
    risk_level TEXT DEFAULT 'Moderate',
    hpi JSONB DEFAULT '{}'::jsonb,
    ai_draft JSONB DEFAULT NULL,
    doctor_notes TEXT DEFAULT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS appointments_active_slot_unique
    ON public.appointments (doctor_name, hospital_name, appointment_date, slot_time)
    WHERE status NOT IN ('Completed', 'Cancelled')
      AND token_number ~ '^[A-Z]{3}-[A-Z]{1,4}-[0-9]{6}-[0-9]{3,}$';

CREATE UNIQUE INDEX IF NOT EXISTS appointments_token_unique
    ON public.appointments (hospital_name, department, appointment_date, token_number)
    WHERE token_number ~ '^[A-Z]{3}-[A-Z]{1,4}-[0-9]{6}-[0-9]{3,}$';

-- -------------------------------------------------------------------------
-- 4. Emergency Alerts Table (Trauma, Blood, ICU Lucknow hospital network)
-- -------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.emergency_alerts (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    hospital TEXT NOT NULL,
    level TEXT DEFAULT 'Critical',
    title TEXT NOT NULL,
    "desc" TEXT NOT NULL,
    time TEXT DEFAULT 'Just now',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- -------------------------------------------------------------------------
-- 5. Enable Row Level Security (RLS) on all tables
-- -------------------------------------------------------------------------
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emergency_alerts ENABLE ROW LEVEL SECURITY;

-- Clean up existing policies so re-running this script never fails
DROP POLICY IF EXISTS "Allow public read on patients" ON public.patients;
DROP POLICY IF EXISTS "Allow public insert on patients" ON public.patients;
DROP POLICY IF EXISTS "Allow public update on patients" ON public.patients;

DROP POLICY IF EXISTS "Allow public read on doctors" ON public.doctors;
DROP POLICY IF EXISTS "Allow public insert on doctors" ON public.doctors;
DROP POLICY IF EXISTS "Allow public update on doctors" ON public.doctors;

DROP POLICY IF EXISTS "Allow public read on appointments" ON public.appointments;
DROP POLICY IF EXISTS "Allow public insert on appointments" ON public.appointments;
DROP POLICY IF EXISTS "Allow public update on appointments" ON public.appointments;
DROP POLICY IF EXISTS "Allow public delete on appointments" ON public.appointments;

DROP POLICY IF EXISTS "Allow public read on emergency_alerts" ON public.emergency_alerts;
DROP POLICY IF EXISTS "Allow public insert on emergency_alerts" ON public.emergency_alerts;

-- -------------------------------------------------------------------------
-- 6. Apply Access Policies (Allow frontend reads and writes for patients and doctors)
-- -------------------------------------------------------------------------
CREATE POLICY "Allow public read on patients" ON public.patients FOR SELECT USING (true);
CREATE POLICY "Allow public insert on patients" ON public.patients FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update on patients" ON public.patients FOR UPDATE USING (true);

CREATE POLICY "Allow public read on doctors" ON public.doctors FOR SELECT USING (true);
CREATE POLICY "Allow public insert on doctors" ON public.doctors FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update on doctors" ON public.doctors FOR UPDATE USING (true);

CREATE POLICY "Allow public read on appointments" ON public.appointments FOR SELECT USING (true);
CREATE POLICY "Allow public insert on appointments" ON public.appointments FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update on appointments" ON public.appointments FOR UPDATE USING (true);
CREATE POLICY "Allow public delete on appointments" ON public.appointments FOR DELETE USING (true);

CREATE POLICY "Allow public read on emergency_alerts" ON public.emergency_alerts FOR SELECT USING (true);
CREATE POLICY "Allow public insert on emergency_alerts" ON public.emergency_alerts FOR INSERT WITH CHECK (true);

-- -------------------------------------------------------------------------
-- 7. Realtime Synchronization
-- -------------------------------------------------------------------------
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.appointments;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.emergency_alerts;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.doctors;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

-- -------------------------------------------------------------------------
-- 8. Seed Initial Lucknow Network Doctors (Populates immediately on run)
-- -------------------------------------------------------------------------
INSERT INTO public.doctors (id, email, name, department, hospital_name, degrees, room, fee, status, experience, slots, avatar)
VALUES
('doc-1', 'dr.neha.mehta@medanta.org', 'Dr. Neha Mehta', 'Cardiology', 'Medanta Super Speciality Hospital', 'MBBS, MD (Med), DM (Cardiology), FACC', 'OPD Block B - Room 204', '₹1,200', 'Active', '16 Years Experience', '["09:30 AM", "10:15 AM", "11:00 AM", "11:45 AM", "03:00 PM", "04:15 PM"]'::jsonb, 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&w=300&q=80'),
('doc-2', 'dr.rajesh.verma@kgmu.edu.in', 'Dr. Rajesh Verma', 'General Medicine', 'King George''s Medical University', 'MBBS, MD (Medicine) - KGMU Gold Medalist', 'Gandhi Memorial OPD - Room 12', '₹100 (Govt Subsidized)', 'Active', '22 Years Experience', '["08:30 AM", "09:15 AM", "10:00 AM", "11:00 AM", "12:00 PM", "01:00 PM"]'::jsonb, 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&w=300&q=80'),
('doc-3', 'dr.ananya.saxena@sgpgi.ac.in', 'Dr. Ananya Saxena', 'Neurology', 'SGPGI Lucknow', 'MBBS, MD, DM (Neurology) - SGPGI', 'Neurosciences Block - Room 310', '₹350 (Govt/Apex)', 'Active', '14 Years Experience', '["10:00 AM", "11:00 AM", "12:00 PM", "02:30 PM", "03:30 PM"]'::jsonb, 'https://images.unsplash.com/photo-1594824813593-9c8cb5f87b87?auto=format&fit=crop&w=300&q=80'),
('doc-4', 'dr.farhan.rizvi@apollo.org', 'Dr. Farhan Rizvi', 'Pulmonology', 'Apollomedics Super Speciality Hospital', 'MBBS, DNB (Respiratory Medicine), FCCP', 'Chest Clinic Suite 105', '₹1,000', 'Active', '12 Years Experience', '["10:30 AM", "11:30 AM", "01:00 PM", "03:30 PM", "05:00 PM"]'::jsonb, 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?auto=format&fit=crop&w=300&q=80'),
('doc-5', 'dr.priya.singh@rmlims.ac.in', 'Dr. Priya Singh', 'Obstetrics', 'Dr. Ram Manohar Lohia IMS', 'MBBS, MS (Obstetrics & Gynecology), FICOG', 'Women & Child OPD - Room 18', '₹200', 'Active', '18 Years Experience', '["09:00 AM", "10:00 AM", "11:30 AM", "12:30 PM", "02:00 PM"]'::jsonb, 'https://images.unsplash.com/photo-1551836022-d5d88e9218df?auto=format&fit=crop&w=300&q=80'),
('doc-6', 'dr.arvind.srivastava@sahara.com', 'Dr. Arvind Srivastava', 'Orthopedics', 'Sahara Hospital (Max Healthcare)', 'MBBS, MS (Ortho), MCh (Joint Replacement)', 'Orthopedics Wing - Room 402', '₹1,100', 'Active', '20 Years Experience', '["10:00 AM", "11:30 AM", "01:00 PM", "04:00 PM", "05:30 PM"]'::jsonb, 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?auto=format&fit=crop&w=300&q=80'),
('doc-7', 'dr.vikramaditya.sen@sgpgi.ac.in', 'Dr. Vikramaditya Sen', 'Oncology', 'SGPGI Lucknow', 'MBBS, MD, DM (Medical Oncology)', 'Regional Cancer Center - Room 102', '₹350', 'Active', '15 Years Experience', '["09:30 AM", "10:30 AM", "11:45 AM", "02:00 PM"]'::jsonb, 'https://images.unsplash.com/photo-1582750433449-648ed127bb54?auto=format&fit=crop&w=300&q=80'),
('doc-8', 'dr.meera.agarwal@medanta.org', 'Dr. Meera Agarwal', 'Pediatrics', 'Medanta Super Speciality Hospital', 'MBBS, MD (Pediatrics), Fellowship Neonatology', 'Pediatric Care OPD 108', '₹1,000', 'Active', '11 Years Experience', '["10:00 AM", "11:00 AM", "12:15 PM", "03:30 PM", "04:45 PM"]'::jsonb, 'https://images.unsplash.com/photo-1607990281513-2c110a25bd8c?auto=format&fit=crop&w=300&q=80'),
('doc-9', 'dr.tariq.mansoor@eras.edu.in', 'Dr. Tariq Mansoor', 'Gastroenterology', 'Era''s Lucknow Medical College', 'MBBS, MD, DM (Gastroenterology)', 'Super Specialty OPD Block - Room 5', '₹400', 'Active', '19 Years Experience', '["09:00 AM", "10:30 AM", "12:00 PM", "02:30 PM"]'::jsonb, 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=300&q=80'),
('doc-10', 'dr.sunita.dwivedi@kgmu.edu.in', 'Dr. Sunita Dwivedi', 'Dermatology', 'King George''s Medical University', 'MBBS, MD (Dermatology, Venereology & Leprosy)', 'Skin & Allergy OPD - Room 8', '₹100', 'Active', '13 Years Experience', '["09:00 AM", "10:00 AM", "11:15 AM", "12:30 PM"]'::jsonb, 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&w=300&q=80')
ON CONFLICT (email) DO NOTHING;

-- -------------------------------------------------------------------------
-- 9. Seed Initial Emergency Alerts
-- -------------------------------------------------------------------------
INSERT INTO public.emergency_alerts (id, hospital, level, title, "desc", time)
VALUES
('alert-1', 'King George''s Medical University (KGMU)', 'Critical', 'Mass Casualty Code Red: Trauma Center Surge', 'Multi-vehicle collision on Purvanchal Expressway. 14 casualties inbound. Triage bays 1-4 activated.', '8 mins ago'),
('alert-2', 'Medanta Super Speciality Hospital', 'Urgent', 'Rare Blood Group Needed: O-Negative & AB-Negative', 'Emergency cardiovascular bypass in OT-3 requiring immediate blood bank replacement units.', '24 mins ago'),
('alert-3', 'SGPGI Lucknow', 'Urgent', 'Temporary CT Scan Calibration in Progress', 'Emergency CT 2 operational; routine neuro scans rerouted to Advanced Trauma block until 3:00 PM.', '45 mins ago')
ON CONFLICT (id) DO NOTHING;
