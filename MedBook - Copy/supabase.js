// =========================================================================
// 🏥 MEDBOOK SUPABASE BACKEND & REAL-TIME SYNCHRONIZATION ENGINE
// =========================================================================
// 🔑 PASTE YOUR SUPABASE CREDENTIALS HERE:
//
// 1. Go to your Supabase Project: https://supabase.com/dashboard
// 2. In the left sidebar, click "Project Settings" (gear icon) -> "API"
// 3. Copy "Project URL" and paste into SUPABASE_URL below
// 4. Copy "anon public" key and paste into SUPABASE_ANON_KEY below
// =========================================================================

const SUPABASE_URL = 'https://weorlflzylijtaseqcil.supabase.co'; // <-- PASTE YOUR SUPABASE URL HERE (e.g. 'https://xyzcompany.supabase.co')
const SUPABASE_ANON_KEY = 'sb_publishable_hFPVvjt1NqihA6NpRLzJGQ_pRZZxHwh'; // <-- PASTE YOUR SUPABASE ANON KEY HERE (e.g. 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...')

// =========================================================================

(function () {
  const STORAGE_KEY = 'medbook-supabase-credentials';
  const APPOINTMENT_KEY = 'medbook-local-appointments';
  const DOCTORS_KEY = 'medbook-local-doctors';
  const ALERTS_KEY = 'medbook-local-alerts';
  const PATIENTS_ACCOUNT_KEY = 'medbook-patient-accounts';
  const DOCTORS_ACCOUNT_KEY = 'medbook-doctor-accounts';

  let supabaseClient = null;

  function readStorage(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function getCredentials() {
    // 1. Check code constants first
    if (typeof SUPABASE_URL === 'string' && SUPABASE_URL.trim() &&
        typeof SUPABASE_ANON_KEY === 'string' && SUPABASE_ANON_KEY.trim()) {
      return { url: SUPABASE_URL.trim(), key: SUPABASE_ANON_KEY.trim() };
    }
    // 2. Check localStorage fallback
    const stored = readStorage(STORAGE_KEY, { url: '', key: '' });
    return {
      url: typeof stored.url === 'string' ? stored.url.trim() : '',
      key: typeof stored.key === 'string' ? stored.key.trim() : ''
    };
  }

  function saveCredentials(url, key) {
    const cleanUrl = typeof url === 'string' ? url.trim() : '';
    const cleanKey = typeof key === 'string' ? key.trim() : '';
    writeStorage(STORAGE_KEY, { url: cleanUrl, key: cleanKey });
    initClient();
    return { url: cleanUrl, key: cleanKey };
  }

  function initClient() {
    const creds = getCredentials();
    if (window.supabase && typeof window.supabase.createClient === 'function' && creds.url && creds.key) {
      try {
        supabaseClient = window.supabase.createClient(creds.url, creds.key);
        console.log('[MedBook] Supabase client connected successfully to:', creds.url);
        // Quiet background sync with Supabase
        fetchAppointments().catch(() => {});
        syncDoctorsFromSupabase().catch(() => {});
      } catch (err) {
        console.warn('[MedBook] Failed to initialize Supabase client:', err);
        supabaseClient = null;
      }
    } else {
      supabaseClient = null;
    }
    return supabaseClient;
  }

  function isConnected() {
    const creds = getCredentials();
    return Boolean(supabaseClient && creds.url && creds.key);
  }

  // --- PATIENT AUTHENTICATION ---
  async function registerPatient({ email, password, name, age, phone }) {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    const cleanAge = Number(age) || 30;
    const cleanPhone = phone ? phone.trim() : '';

    let authUserId = null;

    if (isConnected()) {
      try {
        const { data, error } = await supabaseClient.auth.signUp({
          email: cleanEmail,
          password: password,
          options: {
            data: { name: cleanName, age: cleanAge, phone: cleanPhone, role: 'patient' }
          }
        });
        if (error && !error.message.includes('already registered')) {
          console.warn('Supabase Auth error:', error.message);
        }
        authUserId = data?.user?.id || null;

        await supabaseClient.from('patients').upsert({
          email: cleanEmail,
          name: cleanName,
          age: cleanAge,
          phone: cleanPhone,
          auth_id: authUserId
        }, { onConflict: 'email' });
      } catch (err) {
        console.warn('Supabase patient register error:', err);
      }
    }

    // Cache patient account
    const accounts = readStorage(PATIENTS_ACCOUNT_KEY, []);
    const existingIdx = accounts.findIndex(a => a.email === cleanEmail);
    const patientObj = { email: cleanEmail, password, name: cleanName, age: cleanAge, phone: cleanPhone, role: 'patient' };
    
    if (existingIdx >= 0) {
      accounts[existingIdx] = patientObj;
    } else {
      accounts.push(patientObj);
    }
    writeStorage(PATIENTS_ACCOUNT_KEY, accounts);

    // Set active session
    const session = { email: cleanEmail, name: cleanName, age: cleanAge, phone: cleanPhone, role: 'patient' };
    writeStorage('medbook_patient_session', session);
    return { success: true, session };
  }

  async function loginPatient({ email, password }) {
    const cleanEmail = email.trim().toLowerCase();

    if (isConnected()) {
      try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({
          email: cleanEmail,
          password: password
        });

        if (!error && data?.user) {
          const { data: profile } = await supabaseClient
            .from('patients')
            .select('*')
            .eq('email', cleanEmail)
            .single();

          const name = profile?.name || data.user.user_metadata?.name || cleanEmail.split('@')[0];
          const age = profile?.age || data.user.user_metadata?.age || 30;
          const phone = profile?.phone || data.user.user_metadata?.phone || '';

          const session = { email: cleanEmail, name, age, phone, role: 'patient' };
          writeStorage('medbook_patient_session', session);
          return { success: true, session };
        }
      } catch (err) {
        console.warn('Supabase sign in failed, checking local storage:', err);
      }
    }

    // Local fallback check
    const accounts = readStorage(PATIENTS_ACCOUNT_KEY, []);
    const match = accounts.find(a => a.email === cleanEmail && a.password === password);
    if (match) {
      const session = { email: match.email, name: match.name, age: match.age, phone: match.phone, role: 'patient' };
      writeStorage('medbook_patient_session', session);
      return { success: true, session };
    }

    return { success: false, error: 'Invalid email or password. Please create an account first.' };
  }

  // --- DOCTOR AUTHENTICATION ---
  async function registerDoctor({ email, password, name, department, hospital, phone }) {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    const cleanDept = department || 'General Medicine';
    const cleanHosp = hospital || 'Medanta Super Speciality Hospital';
    const cleanPhone = phone ? phone.trim() : '';

    let authUserId = null;

    if (isConnected()) {
      try {
        const { data, error } = await supabaseClient.auth.signUp({
          email: cleanEmail,
          password: password,
          options: {
            data: { name: cleanName, department: cleanDept, hospital: cleanHosp, role: 'doctor' }
          }
        });
        if (error && !error.message.includes('already registered')) {
          console.warn('Supabase Auth doctor error:', error.message);
        }
        authUserId = data?.user?.id || null;

        await supabaseClient.from('doctors').upsert({
          email: cleanEmail,
          name: cleanName,
          department: cleanDept,
          hospital_name: cleanHosp,
          auth_id: authUserId,
          status: 'Active',
          slots: ['09:30 AM', '10:30 AM', '11:30 AM', '03:00 PM', '04:30 PM']
        }, { onConflict: 'email' });
      } catch (err) {
        console.warn('Supabase doctor register error:', err);
      }
    }

    // Save to local doctor accounts
    const accounts = readStorage(DOCTORS_ACCOUNT_KEY, []);
    const existingIdx = accounts.findIndex(a => a.email === cleanEmail);
    const doctorObj = { email: cleanEmail, password, name: cleanName, department: cleanDept, hospital: cleanHosp, phone: cleanPhone, role: 'doctor' };
    
    if (existingIdx >= 0) {
      accounts[existingIdx] = doctorObj;
    } else {
      accounts.push(doctorObj);
    }
    writeStorage(DOCTORS_ACCOUNT_KEY, accounts);

    // Also register in local doctor list
    const currentDocs = getDoctors();
    const existingDoctorIndex = currentDocs.findIndex(d => d.email === cleanEmail || d.name === cleanName);
    if (existingDoctorIndex >= 0) {
      currentDocs[existingDoctorIndex] = { ...currentDocs[existingDoctorIndex], email: cleanEmail, name: cleanName, department: cleanDept, hospital_name: cleanHosp };
    } else {
      currentDocs.push({
        id: `doc-${Date.now()}`,
        email: cleanEmail,
        name: cleanName,
        department: cleanDept,
        hospital_name: cleanHosp,
        degrees: 'MBBS, MD',
        experience: 'Specialist Physician',
        room: 'OPD Room 101',
        fee: '₹800',
        status: 'Active',
        slots: ['09:30 AM', '10:30 AM', '11:30 AM', '03:00 PM', '04:30 PM'],
        schedule: {},
        avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&w=300&q=80'
      });
      writeStorage(DOCTORS_KEY, currentDocs);
    }

    const session = { email: cleanEmail, name: cleanName, department: cleanDept, hospital: cleanHosp, role: 'doctor' };
    writeStorage('medbook_doctor_session', session);
    return { success: true, session };
  }

  async function loginDoctor({ email, password }) {
    const cleanEmail = email.trim().toLowerCase();

    if (isConnected()) {
      try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({
          email: cleanEmail,
          password: password
        });

        if (!error && data?.user) {
          const { data: profile } = await supabaseClient
            .from('doctors')
            .select('*')
            .eq('email', cleanEmail)
            .single();

          const name = profile?.name || data.user.user_metadata?.name || 'Dr. Specialist';
          const department = profile?.department || data.user.user_metadata?.department || 'General Medicine';
          const hospital = profile?.hospital_name || data.user.user_metadata?.hospital || 'Medanta Super Speciality Hospital';

          const session = { email: cleanEmail, name, department, hospital, role: 'doctor' };
          writeStorage('medbook_doctor_session', session);
          return { success: true, session };
        }
      } catch (err) {
        console.warn('Supabase doctor sign in failed, checking local accounts:', err);
      }
    }

    // Local fallback check
    const accounts = readStorage(DOCTORS_ACCOUNT_KEY, []);
    const match = accounts.find(a => a.email === cleanEmail && a.password === password);
    if (match) {
      const session = { email: match.email, name: match.name, department: match.department, hospital: match.hospital, role: 'doctor' };
      writeStorage('medbook_doctor_session', session);
      return { success: true, session };
    }

    return { success: false, error: 'Invalid doctor email or password. Please register your doctor profile first.' };
  }

  // --- DOCTOR DATA & SLOTS ---
  function initDoctors() {
    const stored = readStorage(DOCTORS_KEY, null);
    if (!stored || !Array.isArray(stored) || !stored.length) {
      const initial = window.MEDBOOK_DATA?.doctors || [];
      writeStorage(DOCTORS_KEY, initial);
      return initial;
    }
    return stored;
  }

  function getDoctors() {
    return initDoctors();
  }

  async function syncDoctorsFromSupabase() {
    if (isConnected()) {
      try {
        const { data, error } = await supabaseClient.from('doctors').select('*');
        if (!error && Array.isArray(data) && data.length > 0) {
          const current = getDoctors();
          const merged = [...current];
          data.forEach(remoteDoc => {
            const idx = merged.findIndex(d => d.email === remoteDoc.email || d.id === remoteDoc.id || d.name === remoteDoc.name);
            if (idx >= 0) {
              merged[idx] = { ...merged[idx], ...remoteDoc };
            } else {
              merged.push(remoteDoc);
            }
          });
          writeStorage(DOCTORS_KEY, merged);
          return merged;
        }
      } catch (err) {
        console.warn('[MedBook] Doctor sync error:', err);
      }
    }
    return getDoctors();
  }

  function subscribeToDoctors(callback) {
    if (!isConnected()) return null;
    try {
      return supabaseClient
        .channel('medbook-realtime-doctors')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'doctors' }, async () => {
          await syncDoctorsFromSupabase();
          if (typeof callback === 'function') callback();
        })
        .subscribe();
    } catch (err) {
      console.warn('[MedBook Realtime] Doctor subscription error:', err);
      return null;
    }
  }

  async function updateDoctorSlots(doctorId, newSlots) {
    const doctors = getDoctors();
    const updated = doctors.map(doc => {
      if (doc.id === doctorId || doc.name === doctorId || doc.email === doctorId) {
        return { ...doc, slots: newSlots, lastUpdated: new Date().toISOString() };
      }
      return doc;
    });
    writeStorage(DOCTORS_KEY, updated);

    if (isConnected()) {
      try {
        await supabaseClient
          .from('doctors')
          .update({ slots: newSlots })
          .or(`id.eq.${doctorId},name.eq.${doctorId},email.eq.${doctorId}`);
      } catch (err) {
        console.warn('Supabase doctor slots update error:', err);
      }
    }

    return updated;
  }

  async function updateDoctorSchedule(doctorEmail, day, daySlots) {
    const doctors = getDoctors();
    const updated = doctors.map(doc => {
      if (doc.email !== doctorEmail) return doc;
      return { ...doc, schedule: { ...(doc.schedule || {}), [day]: daySlots }, lastUpdated: new Date().toISOString() };
    });
    writeStorage(DOCTORS_KEY, updated);

    if (isConnected()) {
      const { error } = await supabaseClient
        .from('doctors')
        .update({ schedule: updated.find(doc => doc.email === doctorEmail)?.schedule || { [day]: daySlots } })
        .eq('email', doctorEmail);
      if (error) {
        writeStorage(DOCTORS_KEY, doctors);
        throw new Error(`Could not save timetable: ${error.message}`);
      }
    }

    return updated;
  }

  async function updateDoctorStatus(doctorId, newStatus) {
    const doctors = getDoctors();
    const updated = doctors.map(doc => {
      if (doc.id === doctorId || doc.name === doctorId || doc.email === doctorId) {
        return { ...doc, status: newStatus };
      }
      return doc;
    });
    writeStorage(DOCTORS_KEY, updated);

    if (isConnected()) {
      try {
        await supabaseClient
          .from('doctors')
          .update({ status: newStatus })
          .or(`id.eq.${doctorId},name.eq.${doctorId},email.eq.${doctorId}`);
      } catch (err) {
        console.warn('Supabase doctor status update error:', err);
      }
    }

    return updated;
  }

  // --- APPOINTMENTS & LIVE OPD QUEUE ---
  function initAppointments() {
    const current = readStorage(APPOINTMENT_KEY, null);
    if (!current || !Array.isArray(current) || !current.length) {
      const seed = Array.isArray(window.MEDBOOK_DATA?.appointments)
        ? window.MEDBOOK_DATA.appointments
        : [];
      writeStorage(APPOINTMENT_KEY, seed);
      return seed;
    }
    return current;
  }

  function getLocalAppointments() {
    return initAppointments();
  }

  function saveLocalAppointments(list) {
    writeStorage(APPOINTMENT_KEY, list);
  }

  async function createAppointment(patient) {
    const list = getLocalAppointments();
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const appointmentDate = patient.appointment_date || today;
    const hospitalName = patient.hospital_name || "Medanta Super Speciality Hospital";
    const department = patient.department || 'General Medicine';
    const hospitalPrefix = hospitalName.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, '') || 'MED';
    const departmentPrefix = department.slice(0, 4).toUpperCase().replace(/[^A-Z]/g, '') || 'GEN';
    const datePrefix = appointmentDate.replace(/-/g, '').slice(2);
    const queue = list.filter(item =>
      item.hospital_name === hospitalName &&
      item.department === department &&
      item.appointment_date === appointmentDate
    );
    const nextNumber = queue.reduce((max, item) => {
      const match = String(item.token_number || '').match(/-(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;
    const tokenNumber = patient.token_number || `${hospitalPrefix}-${departmentPrefix}-${datePrefix}-${String(nextNumber).padStart(3, '0')}`;

    const safePatient = {
      id: patient.id || `apt-${Date.now()}`,
      token_number: tokenNumber,
      patient_name: patient.patient_name || 'Patient',
      patient_email: patient.patient_email || '',
      patient_age: Number(patient.patient_age) || 30,
      patient_gender: patient.patient_gender || 'Not specified',
      hospital_name: hospitalName,
      department,
      doctor_name: patient.doctor_name || 'Any available doctor',
      slot_time: patient.slot_time || '10:00 AM',
      appointment_date: appointmentDate,
      status: patient.status || 'Waiting',
      queue_position: queue.filter(a =>
        a.status === 'Waiting' &&
        a.doctor_name === (patient.doctor_name || 'Any available doctor')
      ).length + 1,
      chief_complaint: patient.chief_complaint || 'General consultation request',
      severity: Number(patient.severity) || 3,
      risk_level: patient.risk_level || 'Moderate',
      hpi: patient.hpi || {},
      ai_draft: patient.ai_draft || null,
      created_at: patient.created_at || new Date().toISOString()
    };

    const nextList = [safePatient, ...list];
    saveLocalAppointments(nextList);

    if (isConnected()) {
      const { data, error } = await supabaseClient.from('appointments').insert([{
          token_number: safePatient.token_number,
          patient_name: safePatient.patient_name,
          patient_email: safePatient.patient_email,
          patient_age: safePatient.patient_age,
          patient_gender: safePatient.patient_gender,
          hospital_name: safePatient.hospital_name,
          department: safePatient.department,
          doctor_name: safePatient.doctor_name,
          slot_time: safePatient.slot_time,
          appointment_date: safePatient.appointment_date,
          status: safePatient.status,
          queue_position: safePatient.queue_position,
          chief_complaint: safePatient.chief_complaint,
          severity: safePatient.severity,
          risk_level: safePatient.risk_level,
          hpi: safePatient.hpi,
          ai_draft: safePatient.ai_draft
        }]).select('*').single();
      if (error) {
        saveLocalAppointments(list);
        throw new Error(`Could not save appointment: ${error.message}`);
      }
      return data ? { ...safePatient, ...data } : safePatient;
    }

    return safePatient;
  }

  async function fetchAppointments() {
    if (isConnected()) {
      try {
        const { data, error } = await supabaseClient
          .from('appointments')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data) && data.length) {
          saveLocalAppointments(data);
          return data;
        }
      } catch (err) {
        console.warn('Supabase fetch appointments error, falling back to local:', err);
      }
    }
    return getLocalAppointments();
  }

  function subscribeToAppointments(callback) {
    if (!isConnected()) return null;
    try {
      const channel = supabaseClient
        .channel('medbook-realtime-appointments')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, async (payload) => {
          console.log('[MedBook Realtime] Live appointment event:', payload.eventType);
          await fetchAppointments();
          if (typeof callback === 'function') {
            callback(payload);
          }
        })
        .subscribe();
      return channel;
    } catch (err) {
      console.warn('[MedBook Realtime] Subscription error:', err);
      return null;
    }
  }

  async function updateAppointmentStatus(id, newStatus) {
    const list = getLocalAppointments();
    const index = list.findIndex((item) => item.id === id || item.token_number === id);
    if (index === -1) return null;

    const updated = { ...list[index], status: newStatus };
    const nextList = [...list];
    nextList[index] = updated;
    saveLocalAppointments(nextList);

    if (isConnected()) {
      try {
        await supabaseClient
          .from('appointments')
          .update({ status: newStatus })
          .or(`id.eq.${id},token_number.eq.${id}`);
      } catch (err) {
        console.warn('Supabase status update error:', err);
      }
    }

    return updated;
  }

  async function attachAiDraftToAppointment(appointmentId, aiDraft) {
    const list = getLocalAppointments();
    const index = list.findIndex((item) => item.id === appointmentId || item.token_number === appointmentId);
    if (index === -1) return null;

    const updated = {
      ...list[index],
      ai_draft: aiDraft,
      chief_complaint: aiDraft.chiefComplaint || list[index].chief_complaint,
      severity: aiDraft.severity || list[index].severity,
      risk_level: aiDraft.riskLevel || list[index].risk_level,
      hpi: aiDraft.hpi || list[index].hpi
    };
    const nextList = [...list];
    nextList[index] = updated;
    saveLocalAppointments(nextList);

    if (isConnected()) {
      try {
        await supabaseClient
          .from('appointments')
          .update({
            ai_draft: aiDraft,
            chief_complaint: updated.chief_complaint,
            severity: updated.severity,
            risk_level: updated.risk_level,
            hpi: updated.hpi
          })
          .or(`id.eq.${appointmentId},token_number.eq.${appointmentId}`);
      } catch (err) {
        console.warn('Supabase attach AI draft error:', err);
      }
    }

    return updated;
  }

  // --- EMERGENCY ALERTS ---
  function getEmergencyAlerts() {
    const stored = readStorage(ALERTS_KEY, null);
    if (!stored || !Array.isArray(stored)) {
      const initial = window.MEDBOOK_DATA?.emergencyAlerts || [];
      writeStorage(ALERTS_KEY, initial);
      return initial;
    }
    return stored;
  }

  async function addEmergencyAlert(alert) {
    const alerts = getEmergencyAlerts();
    const newAlert = {
      id: `alert-${Date.now()}`,
      time: 'Just now',
      ...alert
    };
    const nextAlerts = [newAlert, ...alerts];
    writeStorage(ALERTS_KEY, nextAlerts);

    if (isConnected()) {
      try {
        await supabaseClient.from('emergency_alerts').insert([{
          hospital: newAlert.hospital,
          level: newAlert.level || 'Critical',
          title: newAlert.title,
          desc: newAlert.desc
        }]);
      } catch (err) {
        console.warn('Supabase emergency alert insert error:', err);
      }
    }

    return nextAlerts;
  }

  // --- AUDIO CHIME & SPEECH ANNOUNCEMENT ---
  function playHospitalChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880.00, ctx.currentTime + 0.15);
      osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.35);

      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.95);
    } catch (e) {
      console.warn("Audio chime failed", e);
    }
  }

  function speakAnnouncement(text) {
    playHospitalChime();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.95;
      utterance.pitch = 1.0;
      utterance.lang = 'en-IN';
      window.speechSynthesis.speak(utterance);
    }
  }

  // Initialize client quietly in the background without UI badges
  initClient();

  // Export helper functions
  window.MedBookSupabase = {
    getCredentials,
    saveCredentials,
    initClient,
    isConnected,
    registerPatient,
    loginPatient,
    registerDoctor,
    loginDoctor,
    getDoctors,
    syncDoctorsFromSupabase,
    subscribeToDoctors,
    updateDoctorSlots,
    updateDoctorSchedule,
    updateDoctorStatus,
    createAppointment,
    fetchAppointments,
    subscribeToAppointments,
    updateAppointmentStatus,
    attachAiDraftToAppointment,
    getEmergencyAlerts,
    addEmergencyAlert,
    playHospitalChime,
    speakAnnouncement,
    updateStatusBadge: () => {}
  };
})();