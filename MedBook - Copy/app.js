(function () {
  const state = {
    doctorFilter: 'All',
    activeDoctorPatient: null,
    appointments: []
  };

  function getFilteredAppointments() {
    const list = state.appointments || [];
    if (state.doctorFilter === 'All') return list;
    return list.filter((patient) => patient.department === state.doctorFilter || patient.doctor_name === state.doctorFilter);
  }

  function formatRisk(risk) {
    return risk ? risk.toString().toUpperCase() : 'LOW';
  }

  function renderQueue() {
    const queueEl = document.getElementById('doctorQueue');
    if (!queueEl) return;

    const filtered = getFilteredAppointments();
    if (!filtered.length) {
      queueEl.innerHTML = '<div class="empty-state">No patients found for this filter.</div>';
      return;
    }

    queueEl.innerHTML = filtered.map((patient) => {
      const isActive = state.activeDoctorPatient && state.activeDoctorPatient.id === patient.id;
      return `
        <button class="queue-card ${isActive ? 'active' : ''}" type="button" onclick="selectDoctorPatient('${patient.id}')">
          <div class="queue-topline">
            <span class="token">${patient.token_number}</span>
            <span class="status-pill ${patient.status.toLowerCase().replace(/\s+/g, '-')}">${patient.status}</span>
          </div>
          <div class="queue-name">${patient.patient_name}</div>
          <div class="queue-meta">${patient.department} • ${patient.patient_age} yrs • ${patient.patient_gender}</div>
          <div class="queue-meta">${patient.chief_complaint}</div>
        </button>
      `;
    }).join('');
  }

  function renderPatientDetail() {
    const detailEl = document.getElementById('doctorPatientDetail');
    if (!detailEl) return;

    const list = getFilteredAppointments();
    const selected = state.activeDoctorPatient && list.some((item) => item.id === state.activeDoctorPatient.id)
      ? state.activeDoctorPatient
      : list[0] || null;

    if (!selected) {
      state.activeDoctorPatient = null;
      detailEl.innerHTML = '<div class="empty-state">Select a patient from the OPD queue to review their clinical intake.</div>';
      return;
    }

    state.activeDoctorPatient = selected;
    const hpi = selected.hpi || {};
    const riskClass = selected.risk_level ? selected.risk_level.toLowerCase() : 'low';

    detailEl.innerHTML = `
      <div class="detail-header">
        <div>
          <div class="eyebrow">${selected.token_number}</div>
          <h3>${selected.patient_name}</h3>
        </div>
        <div class="risk-badge ${riskClass}">${formatRisk(selected.risk_level)}</div>
      </div>

      <div class="detail-grid">
        <div class="meta-card">
          <span class="label">Age / Gender</span>
          <strong>${selected.patient_age} yrs • ${selected.patient_gender}</strong>
        </div>
        <div class="meta-card">
          <span class="label">Department</span>
          <strong>${selected.department}</strong>
        </div>
        <div class="meta-card">
          <span class="label">Doctor</span>
          <strong>${selected.doctor_name}</strong>
        </div>
        <div class="meta-card">
          <span class="label">Visit Slot</span>
          <strong>${selected.slot_time}</strong>
        </div>
      </div>

      <div class="clinical-box">
        <div class="label">Chief complaint</div>
        <p>${selected.chief_complaint}</p>
      </div>

      <div class="clinical-box">
        <div class="label">History of present illness</div>
        <ul>
          <li><span>Onset:</span> ${hpi.onset || 'Not specified'}</li>
          <li><span>Location:</span> ${hpi.location || 'Not specified'}</li>
          <li><span>Character:</span> ${hpi.character || 'Not specified'}</li>
          <li><span>Radiation:</span> ${hpi.radiation || 'Not specified'}</li>
          <li><span>Aggravating:</span> ${hpi.aggravating || 'Not specified'}</li>
          <li><span>Relieving:</span> ${hpi.relieving || 'Not specified'}</li>
          <li><span>History:</span> ${hpi.history || 'Not specified'}</li>
        </ul>
      </div>

      <div class="status-row">
        <label for="statusSelect-${selected.id}">Update status</label>
        <select id="statusSelect-${selected.id}" onchange="updateStatus('${selected.id}', this.value)">
          <option value="Waiting" ${selected.status === 'Waiting' ? 'selected' : ''}>Waiting</option>
          <option value="In Review" ${selected.status === 'In Review' ? 'selected' : ''}>In Review</option>
          <option value="Seen" ${selected.status === 'Seen' ? 'selected' : ''}>Seen</option>
          <option value="Completed" ${selected.status === 'Completed' ? 'selected' : ''}>Completed</option>
        </select>
      </div>
    `;
  }

  function renderDoctorPortal() {
    renderQueue();
    renderPatientDetail();
    const filterButtons = document.querySelectorAll('[data-filter]');
    filterButtons.forEach((button) => {
      const isActive = button.dataset.filter === state.doctorFilter;
      button.classList.toggle('active', isActive);
    });
  }

  async function loadAppointments() {
    const list = await MedBookSupabase.fetchAppointments();
    state.appointments = list || [];
    if (!state.activeDoctorPatient && state.appointments.length) {
      state.activeDoctorPatient = state.appointments[0];
    }
    renderDoctorPortal();
  }

  window.renderDoctorPortal = renderDoctorPortal;
  window.setDoctorFilter = function (filter) {
    state.doctorFilter = filter;
    renderDoctorPortal();
  };

  window.selectDoctorPatient = async function (idOrToken) {
    const list = await MedBookSupabase.fetchAppointments();
    const found = list.find((item) => item.id === idOrToken || item.token_number === idOrToken);
    if (found) {
      state.activeDoctorPatient = found;
      renderDoctorPortal();
    }
  };

  window.updateStatus = async function (id, newStatus) {
    await MedBookSupabase.updateAppointmentStatus(id, newStatus);
    const list = await MedBookSupabase.fetchAppointments();
    const updated = list.find((item) => item.id === id);
    if (updated) state.activeDoctorPatient = updated;
    state.appointments = list;
    renderDoctorPortal();
  };

  function bindFilters() {
    const buttons = document.querySelectorAll('[data-filter]');
    buttons.forEach((button) => {
      button.addEventListener('click', () => {
        window.setDoctorFilter(button.dataset.filter);
      });
    });
  }

  function bindForm() {
    const form = document.getElementById('appointmentForm');
    if (!form) return;

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const formData = new FormData(form);
      const payload = {
        patient_name: formData.get('patient_name') || 'New Patient',
        patient_age: formData.get('patient_age') || 0,
        patient_gender: formData.get('patient_gender') || 'Unknown',
        doctor_name: formData.get('doctor_name') || 'Unassigned',
        department: formData.get('department') || 'General Medicine',
        slot_time: formData.get('slot_time') || 'TBD',
        chief_complaint: formData.get('chief_complaint') || 'General consultation',
        severity: Number(formData.get('severity')) || 1,
        risk_level: formData.get('risk_level') || 'Low',
        status: 'Waiting',
        hospital_name: "King George's Medical University",
        hpi: {
          onset: formData.get('onset') || 'Not yet recorded',
          location: formData.get('location') || 'Not yet recorded',
          character: formData.get('character') || 'Not yet recorded',
          radiation: formData.get('radiation') || 'None',
          aggravating: formData.get('aggravating') || 'Not yet recorded',
          relieving: formData.get('relieving') || 'Not yet recorded',
          history: formData.get('history') || 'Not yet recorded'
        }
      };

      await MedBookSupabase.createAppointment(payload);
      form.reset();
      await loadAppointments();
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    bindFilters();
    bindForm();
    await loadAppointments();
  });
})();