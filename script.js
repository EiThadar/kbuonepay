// ============================================================================
// 01 — DOM helpers, formatting and configuration
// ============================================================================
const $ = id => document.getElementById(id), app = $('app'), modal = $('modal');
const money = n => new Intl.NumberFormat('en-TH', { style: 'currency', currency: 'THB' }).format(n);
const dateOffset = n => {
    let d = new Date();
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'onepay-v5', SES = 'onepay-session', STAFF_CODE = 'KBU-STAFF';
let n = Date.now();
const nid = () => ++n;
// ============================================================================
// 02 — Demo password hashing
// ============================================================================
async function hash(s) {
    try {
        const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('kbu' + s));
        return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
    }
    catch {
        let h = 5381;
        for (const c of 'kbu' + s)
            h = (h * 33 ^ c.charCodeAt(0)) >>> 0;
        return '' + h;
    }
}
const monthLabel = m => /^\d{4}-\d{2}$/.test(m || '') ? new Date(m + '-01T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : 'Month not assigned';
const periodLabel = b => b.category === 'Dormitory' ? monthLabel(b.month) : `Year ${b.year || 1} · ${b.term}`;
const TERMS = { 'Semester 1': 'June – October', 'Semester 2': 'November – February', 'Summer Intake': 'Starts in March' };
const std = (sid, od) => [['Semester 1 Tuition', 'Tuition', 'Semester 1', 40000, od], ['Semester 2 Tuition', 'Tuition', 'Semester 2', 40000, 60]].map(([name, category, term, amount, d]) => ({ id: nid(), sid, name, category, term, amount, due: dateOffset(d), paid: false }));
// ============================================================================
// 03 — Initial demo records
// ============================================================================
async function seed() {
    const p = await hash('student1234'), users = [{ id: 's1', role: 'staff', name: 'Finance Staff', email: 'finance@kbu.ac.th', pw: await hash('staff1234') }, { id: 'u1', role: 'student', name: 'Aye Chan', email: 'u660000000001@ms.kbu.ac.th', pw: p, major: 'Digital Technology Innovation', passport: 'MM123456', building: 'A', room: '101' }, { id: 'u2', role: 'student', name: 'Somchai Dee', email: 'u660000000002@ms.kbu.ac.th', pw: p, major: 'Business Administration', passport: '', building: 'A', room: '101' }];
    const bills = [...std('u1', -5), ...std('u2', 10)];
    bills[1].paid = true;
    Object.assign(bills[1], { method: 'Thai QR / SCB', ref: 'DEMO-1001', paidAt: new Date().toLocaleString() });
    bills.push(...['u1', 'u2'].map(sid => ({ id: nid(), sid, name: 'Dormitory ' + monthLabel(currentBillMonth()), category: 'Dormitory', month: currentBillMonth(), amount: 1900, ...dormDates(currentBillMonth()), paid: false, detail: 'Room A-101: rent share + half of electricity and water' })));
    return { users, bills, notes: [], leaves: [], ann: [{ id: nid(), title: 'Tuition deadline reminder', msg: 'Pay Semester 1 tuition before the due date to stay informed. Announcements now appear here, not in LINE groups.', date: dateOffset(-1) }] };
}
// ============================================================================
// 04 — Application state and billing helpers
// ============================================================================
let D, me = null, page = '', filter = 'All', sel = null, q = '', q2 = '', amode = 'login', arole = 'student';
const save = () => {
    try {
        localStorage.setItem(KEY, JSON.stringify(D));
    }
    catch { }
};
const U = id => D.users.find(u => u.id === id);
const days = b => Math.round((Date.parse(b.due + 'T00:00:00Z') - Date.parse(dateOffset(0) + 'T00:00:00Z')) / 864e5);
const status = b => b.paid ? 'Paid' : b.advance ? 'Available for advance payment' : days(b) < 0 ? `Overdue ${-days(b)} days` : days(b) === 0 ? 'Due today' : `Due in ${days(b)} days`;
const cls = b => b.paid ? 'paid' : !b.advance && days(b) < 0 ? 'late' : '';
const mine = () => D.bills.filter(b => b.sid === me.id && (!b.issue || b.issue <= dateOffset(0))), pend = (l = mine()) => l.filter(b => !b.paid && !b.advance && !locked(b)), sum = a => a.reduce((s, b) => s + total(b), 0);
const late = b => b.category !== 'Dormitory' ? 0 : b.paid ? (b.lateFee || 0) : Math.max(0, -days(b)) * 50;
const total = b => b.amount + late(b);
const urgent = () => pend().filter(b => b.category === 'Dormitory' ? days(b) <= 1 : days(b) <= 7).sort((a, b) => a.due.localeCompare(b.due));
const myNotes = () => D.notes.filter(x => x.sid === me.id).sort((a, b) => b.id - a.id);
// ============================================================================
// 05 — Browser routing and navigation
// ============================================================================
const PAGES = { student: ['Overview', 'Payments', 'Program', 'Reminders', 'Dorm', 'History', 'Profile'], staff: ['Students', 'Dorm Bills', 'Receipts', 'Announcements', 'Profile'] };
function searchRefresh(el, id) {
    const pos = el.selectionStart, end = el.selectionEnd;
    if (id === 'q')
        q = el.value;
    else
        q2 = el.value;
    render();
    const x = $(id);
    x.focus();
    x.setSelectionRange(pos, end);
}
// Hash routing works on GitHub Pages, Live Server and local file URLs.
function routeHash(p, student = null) {
    return '#/' + encodeURIComponent(p.toLowerCase().replaceAll(' ', '-')) + (student ? '/' + encodeURIComponent(student) : '');
}
function readRoute() {
    const parts = location.hash.slice(2).split('/');
    const p = PAGES[me.role].find(x => routeHash(x) === '#/' + parts[0]);
    let student = null;
    if (p === 'Students' && parts[1]) {
        try {
            const id = decodeURIComponent(parts[1]);
            if (U(id)?.role === 'student')
                student = id;
        }
        catch { }
    }
    return { p: p || PAGES[me.role][0], student };
}
function writeRoute(replace = false) {
    const h = routeHash(page, sel);
    if (location.hash === h)
        return;
    history[replace ? 'replaceState' : 'pushState'](null, '', h);
}
function restoreRoute() {
    if (!me)
        return;
    const r = readRoute();
    if (modal.open)
        modal.close();
    notificationOpen = false;
    page = r.p;
    sel = r.student;
    filter = 'All';
    render();
}
window.addEventListener('popstate', restoreRoute);
window.addEventListener('hashchange', () => {
    if (me) {
        const r = readRoute();
        if (r.p !== page || r.student !== sel)
            restoreRoute();
    }
});
function go(p) {
    if (!me || !PAGES[me.role].includes(p))
        return;
    notificationOpen = false;
    page = p;
    sel = null;
    writeRoute();
    render();
}
function selectStudent(id) {
    sel = id;
    writeRoute();
    render();
}
// ============================================================================
// 06 — Bill display and academic year access
// ============================================================================
const info = b => `<div><strong>${esc(b.name)}</strong><br><small>${esc(periodLabel(b))} · ${esc(b.category)} · ${esc(b.due || 'Deadline not assigned')}</small>${b.detail ? `<br><small>${esc(b.detail)}</small>` : ''}</div><div><strong>${money(total(b))}</strong>${late(b) ? `<br><small>Late fee: ${money(late(b))} (฿50/day)</small>` : ''} <span class="tag ${cls(b)}">${status(b)}</span></div>`;
const originalLine = b => `<div class="line">${info(b)}<button onclick="${b.paid ? 'receipt' : 'pay'}(${b.id})">${b.paid ? 'Receipt' : 'Pay'}</button></div>`;
function yearOpen(sid, y) {
    if (y <= 1)
        return true;
    const u = U(sid);
    if ((u?.unlockedYears || []).includes(y))
        return true;
    const prev = D.bills.filter(b => b.sid === sid && b.category === 'Tuition' && (b.year || 1) === y - 1);
    return yearOpen(sid, y - 1) && ['Semester 1', 'Semester 2'].every(t => prev.some(b => b.term === t && b.paid)) && prev.every(b => b.paid);
}
function locked(b) {
    return b.category === 'Tuition' && !b.paid && !yearOpen(b.sid, b.year || 1);
}
function unlockYear(y) {
    if (me.role !== 'staff' || !sel)
        return;
    const u = U(sel);
    u.unlockedYears = [...new Set([...(u.unlockedYears || []), y])];
    save();
    render();
}
const line = b => locked(b) ? `<div class="line">${info(b)}<span class="tag">Locked</span></div>` : originalLine(b);
function home() {
    go(me.role === 'staff' ? 'Students' : 'Overview');
}
function openBill(id) {
    const b = D.bills.find(x => x.id === id);
    if (!b)
        return;
    go(b.category === 'Dormitory' ? 'Dorm' : 'Program');
    b.paid ? receipt(id) : pay(id);
}
const lineS = b => `<div class="line">${info(b)}<div class="actions">${b.paid ? `<button class="sm" onclick="receipt(${b.id})">Receipt</button>` : `<button class="sm" onclick="remind(${b.id})">Send reminder</button><button class="secondary sm" onclick="remind(${b.id},true)">Send both</button>`}<button class="secondary sm" onclick="toggle(${b.id})">Mark ${b.paid ? 'unpaid' : 'paid'}</button><button class="secondary sm" onclick="del(${b.id})">Delete</button></div></div>`;
const annHtml = () => D.ann.map(a => `<div class="ann"><strong>${esc(a.title)}</strong> <small>${esc(a.date)}</small><p>${esc(a.msg)}</p></div>`).join('') || '<p class="muted">No announcements yet.</p>';
const noteHtml = () => myNotes().map(x => `<div class="note ${x.urgent ? '' : 'n'}"><span class="tag ${x.urgent ? 'urgent' : ''}">${x.urgent ? 'Urgent' : 'Notice'}</span> <small>${esc(x.date)} · from Finance</small><p>${esc(x.msg)}</p></div>`).join('') || '<p class="muted">No messages from staff.</p>';
// ============================================================================
// 07 — Academic programs and registration fields
// ============================================================================
// ---------- auth ----------
const MAJORS = ['Business Administration', 'Hotel and Restaurant Management', 'Digital Technology Innovation', 'Aviation Industry Management', 'Civil Engineering', 'Fashion Design', 'Sport Science', 'Architecture', 'Nursing Science', 'Thai For Foreigner', 'English Language', 'Korean Language', 'Laws', 'Psychology'];
const intlMajors = MAJORS.filter(m => !['Laws', 'Psychology', 'Nursing Science', 'Sport Science'].includes(m));
function programPanel() {
    const pr = me.program || 'International Program', list = pr === 'Thai Program' ? MAJORS : intlMajors;
    return `<div class="card"><h2>Academic program</h2><label>Program</label><select onchange="changeProgram(this.value)">${['International Program', 'Thai Program'].map(x => `<option ${x === pr ? 'selected' : ''}>${x}</option>`).join('')}</select><label>Major</label><select onchange="me.major=this.value;save();render()">${list.map(x => `<option ${x === me.major ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><p>Estimated tuition: ฿80,000/year · ฿40,000 per regular semester. Summer fee not specified. Actual fees may vary.</p></div>`;
}
function changeProgram(v) {
    me.program = v;
    const list = v === 'Thai Program' ? MAJORS : intlMajors;
    if (!list.includes(me.major))
        me.major = list[0];
    save();
    render();
}
function dormDates(m) {
    const [y, n] = m.split('-').map(Number);
    return { issue: m + '-25', due: `${y + (n === 12 ? 1 : 0)}-${String(n === 12 ? 1 : n + 1).padStart(2, '0')}-05` };
}
function currentBillMonth() {
    const t = dateOffset(0);
    if (t.slice(8) >= '25')
        return t.slice(0, 7);
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
const majorSel = (id, v = '') => `<select id="${id}" required><option value="" ${v ? '' : 'selected'} disabled>Select major</option>${MAJORS.map(m => `<option value="${m}" ${m === v ? 'selected' : ''}>${m}</option>`).join('')}</select>`;
const roomIn = (id, v = '') => `<input id="${id}" required inputmode="numeric" pattern="[0-9]{3,4}" minlength="3" maxlength="4" placeholder="e.g. 101 or 1205" value="${esc(v)}">`;
const ROOM_OK = r => /^\d{3,4}$/.test(r);
// ============================================================================
// 08 — Authentication screens
// ============================================================================
function authView0() {
    const reg = amode === 'register', rs = amode === 'reset', st = arole === 'staff';
    $('auth').innerHTML = `<div class="authbox"><div class="auth-brand"><img src="assets/kbu-logo.jpg" alt="Kasem Bundit University"><div><span>Kasem Bundit University</span><h1>KBU OnePay</h1></div></div><small class="muted">One University. One Platform. Every Payment.</small>
<div class="seg"><button class="${!st ? 'on' : ''}" onclick="arole='student';authView()">Student</button><button class="${st ? 'on' : ''}" onclick="arole='staff';authView()">Staff</button></div>
${rs ? '<h2>Reset password</h2>' : `<div class="seg"><button class="${!reg ? 'on' : ''}" onclick="amode='login';authView()">Log in</button><button class="${reg ? 'on' : ''}" onclick="amode='register';authView()">Register</button></div>`}
<form onsubmit="${rs ? 'doReset' : reg ? 'doReg' : 'doLogin'}(event)">${reg || (rs && st) ? `<label for="f_name">Full name</label><input id="f_name" required maxlength="80" autocomplete="name">` : ''}
<label for="f_email">${st ? 'Staff email (name@kbu.ac.th)' : 'School email (u + 12 digits @ms.kbu.ac.th)'}</label><input id="f_email" type="email" required placeholder="${st ? 'finance@kbu.ac.th' : 'u660000000001@ms.kbu.ac.th'}" autocomplete="username">
${reg && !st ? `<label for="f_major">Major</label>${majorSel('f_major')}<label for="f_pass">Passport (optional)</label><input id="f_pass" maxlength="15">
<div class="two"><div><label for="f_bld">Dorm building</label><select id="f_bld">${'ABCDE'.split('').map(c => `<option>${c}</option>`).join('')}</select></div><div><label for="f_room">Room number</label>${roomIn('f_room')}</div></div>` : ''}
${rs && !st ? `<label for="f_major">Major</label>${majorSel('f_major')}<label for="f_room">Room number</label>${roomIn('f_room')}` : ''}
<label for="f_pw">${rs ? 'New password' : 'Password'}</label><input id="f_pw" type="password" required minlength="8" autocomplete="${reg || rs ? 'new-password' : 'current-password'}">
${reg || rs ? `<label for="f_pw2">Confirm password</label><input id="f_pw2" type="password" required minlength="8">` : ''}
<div class="err" id="err"></div><div class="actions"><button style="width:100%">${rs ? 'Reset password' : reg ? 'Create account' : 'Log in'}</button></div></form>
${rs ? `<button class="linkbtn" onclick="amode='login';authView()">Back to log in</button>` : reg ? '' : `<button class="linkbtn" onclick="amode='reset';authView()">Forgot password?</button><div class="notice"><small>Demo accounts<br>Student: u660000000001@ms.kbu.ac.th / student1234<br>Staff: finance@kbu.ac.th / staff1234</small></div>`}</div>`;
}
function authView() {
    authView0();
    $('auth').firstChild.insertAdjacentHTML('afterbegin', langSel());
    $('auth').insertAdjacentHTML('afterbegin', `<section class="campus-panel"><div class="campus-banner"><img src="assets/kbu-banner.jpg" alt="Kasem Bundit University banner"></div><div class="campus-copy"><span class="campus-kicker">KBU • STUDENT FINANCE</span><h2>University life,<br>simplified.</h2><p>One place to manage tuition, dormitory bills and important payment reminders.</p></div><footer>Independent student hackathon project · KBU OnePay</footer></section>`);
    tr($('auth'));
}
// ============================================================================
// 09 — Rendering and notification drawer
// ============================================================================
let notificationOpen = false;
function render() {
    render0();
    if (me)
        renderNotifications();
    $('who').insertAdjacentHTML('beforeend', langSel());
    tr(document.body);
}
function renderNotifications() {
    const el = $('notificationBar');
    if (!me || me.role !== 'student' || !notificationOpen) {
        el.hidden = true;
        return;
    }
    const notes = myNotes().filter(x => !x.read), bills = urgent();
    el.hidden = false;
    el.innerHTML = `<div class="line"><strong>Payment notifications</strong><div class="actions"><button class="secondary sm" onclick="readNotifications()">Mark as read</button><button class="secondary sm" onclick="notificationOpen=false;renderNotifications()">Close</button></div></div>${notes.map(x => `<div class="note"><strong>Message from Finance</strong><p>${esc(x.msg)}</p></div>`).join('')}${bills.map(b => `<div class="note"><strong>${esc(b.name)}</strong><p>${esc(status(b))} · ${money(total(b))}${late(b) ? ' · Late fee ' + money(late(b)) : ''}</p><button class="secondary sm" onclick="openBill(${b.id})">View bill</button></div>`).join('') || (!notes.length ? '<p>No urgent payments.</p>' : '')}<button class="secondary sm" onclick="go('Reminders')">View all reminders</button>`;
    tr(el);
}
function readNotifications() {
    myNotes().forEach(x => x.read = true);
    save();
    notificationOpen = false;
    render();
}
function openNotifications() {
    notificationOpen = !notificationOpen;
    renderNotifications();
}
function show() {
    tr(modal);
    modal.showModal();
}
const fail = m => {
    const e = $('err');
    e.textContent = m;
    e._o = undefined;
    tr(e);
};
// ============================================================================
// 10 — Login, registration and session management
// ============================================================================
async function doLogin(e) {
    e.preventDefault();
    const u = D.users.find(x => x.email === $('f_email').value.trim().toLowerCase() && x.role === arole);
    if (!u || u.pw !== await hash($('f_pw').value))
        return fail('Email or password is incorrect for this account type.');
    start(u);
}
async function doReg(e) {
    e.preventDefault();
    const st = arole === 'staff', email = $('f_email').value.trim().toLowerCase(), pw = $('f_pw').value;
    if (st ? !/^[^@\s]+@kbu\.ac\.th$/.test(email) : !/^u\d{12}@ms\.kbu\.ac\.th$/.test(email))
        return fail(st ? 'Use your KBU staff email ending in @kbu.ac.th.' : 'Use your school email: u followed by 12 digits, then @ms.kbu.ac.th.');
    if (D.users.some(x => x.email === email))
        return fail('This email is already registered. Log in instead.');
    if (pw !== $('f_pw2').value)
        return fail('Passwords do not match.');
    const u = { id: (st ? 's' : 'u') + nid(), role: arole, name: $('f_name').value.trim(), email, pw: await hash(pw) };
    if (!st) {
        const room = $('f_room').value.trim();
        if (!ROOM_OK(room))
            return fail('Room number must be 3 to 4 digits.');
        Object.assign(u, { major: $('f_major').value, passport: $('f_pass').value.trim(), building: $('f_bld').value, room });
        D.bills.push(...std(u.id, 14));
    }
    D.users.push(u);
    save();
    start(u);
}
function ensureTuition(u) {
    if (u.role !== 'student')
        return;
    for (let year = 1; year <= 4; year++)
        for (const term of ['Semester 1', 'Semester 2']) {
            if (!D.bills.some(b => b.sid === u.id && b.category === 'Tuition' && (b.year || 1) === year && b.term === term))
                D.bills.push({ id: nid(), sid: u.id, name: term + ' Tuition', category: 'Tuition', year, term, amount: 40000, due: '', advance: true, paid: false });
        }
}
function start(u, restore = false) {
    me = u;
    ensureTuition(u);
    save();
    notificationOpen = true;
    try {
        sessionStorage.setItem(SES, u.id);
    }
    catch { }
    const r = restore ? readRoute() : { p: PAGES[u.role][0], student: null };
    page = r.p;
    sel = r.student;
    writeRoute(true);
    document.body.classList.remove('out');
    render();
}
function logout() {
    notificationOpen = false;
    $('notificationBar').hidden = true;
    me = null;
    history.replaceState(null, '', '#/login');
    try {
        sessionStorage.removeItem(SES);
    }
    catch { }
    document.body.classList.add('out');
    amode = 'login';
    authView();
}
// ============================================================================
// 11 — Portal layout and page dispatch
// ============================================================================
// ---------- pages ----------
function render0() {
    if (!me)
        return;
    const st = me.role === 'staff';
    $('heading').textContent = page === 'Program' ? (me.program || 'International Program') : page;
    $('sub').textContent = st ? 'Staff portal' : `Student · Room ${me.building}-${me.room}`;
    $('who').innerHTML = `<strong>${esc(me.name)}</strong><br><small>${st ? 'Finance staff' : esc(me.major)}</small>`;
    $('nav').innerHTML = PAGES[me.role].map(p => `<button class="${p === page ? 'active' : ''}" onclick="go('${p}')">${p === 'Program' ? (me.program || 'International Program') : p}</button>`).join('');
    $('remBtn').style.display = st ? 'none' : '';
    if (!st)
        $('count').textContent = myNotes().filter(x => !x.read).length + urgent().length;
    app.innerHTML = (st ? S : P)[page]();
    if (!st && page !== 'Overview')
        app.insertAdjacentHTML('afterbegin', `<div class="flowlinks"><button class="linkbtn" onclick="home()">Overview</button><span> / ${esc(page === 'Program' ? (me.program || 'International Program') : page)}</span><span class="flowspacer"></span><button class="linkbtn" onclick="filter='All';go('Payments')">Payments</button><button class="linkbtn" onclick="go('History')">History</button></div>`);
    if (page === 'Reminders' && myNotes().some(x => !x.read)) {
        myNotes().forEach(x => x.read = true);
        save();
        $('count').textContent = urgent().length;
    }
}
// ============================================================================
// 12 — Student page templates
// ============================================================================
const P = {
    Overview: () => `<div class="hero"><small>Your student finance hub</small><div class="amount">${money(sum(pend()))}</div><p>Total outstanding · ${pend().length} unpaid bills · ${pend().filter(b => days(b) < 0).length} overdue</p><button class="secondary" onclick="filter='All';go('Payments')">View and pay bills</button></div><div class="grid">${['Tuition', 'Dormitory'].map(c => `<div class="card"><small>${c}</small><h2>${money(sum(pend().filter(b => b.category === c)))}</h2><button class="secondary" onclick="go('${c === 'Tuition' ? 'Program' : 'Dorm'}')">View bills</button></div>`).join('')}</div>${myNotes().some(x => !x.read) ? `<div class="card"><h2>New messages from staff</h2>${noteHtml()}</div>` : ''}<div class="card"><h2>Announcements</h2>${annHtml()}</div><div class="card"><h2>Upcoming payments</h2>${pend().sort((a, b) => a.due.localeCompare(b.due)).map(line).join('') || 'All bills paid.'}</div>`,
    Payments: () => programPanel() + `<div class="card"><label for="filter">Fee category</label><select id="filter" onchange="filter=this.value;render()">${['All', 'Tuition', 'Dormitory'].map(c => `<option value="${c}" ${filter === c ? 'selected' : ''}>${c}</option>`).join('')}</select>${mine().filter(b => filter === 'All' || b.category === filter).map(line).join('') || '<p>No bills.</p>'}</div>`,
    Program: () => programPanel() + yearView(mine()),
    Reminders: () => `<div class="card"><h2>Messages from staff</h2>${noteHtml()}</div><div class="card"><h2>Announcements</h2>${annHtml()}</div><div class="card"><h2>Payment reminders</h2>${urgent().map(line).join('') || 'No urgent payments.'}</div>`,
    History: () => `<div class="card"><h2>Payment history</h2><p>Total paid: <strong>${money(sum(mine().filter(b => b.paid)))}</strong></p>${mine().filter(b => b.paid).map(line).join('') || 'No payments yet. Paid bills appear here with a receipt.'}</div>`
};
// ============================================================================
// 13 — Academic year display
// ============================================================================
const yearOptions = () => [1, 2, 3, 4].map(y => `<option value="${y}">Year ${y}</option>`).join('');
function yearView(bills) {
    bills = bills.filter(b => b.category === 'Tuition');
    return [1, 2, 3, 4].map(y => {
        const l = bills.filter(b => (b.year || 1) === y), pd = sum(l.filter(b => b.paid)), due = sum(l.filter(b => !b.paid));
        return `<div class="card"><h2>Academic Year ${y}</h2>${yearOpen(l[0]?.sid || me.id, y) ? '<span class="tag paid">Available</span>' : `<p class="muted">Locked — complete previous year or receive staff approval.</p>${me.role === 'staff' ? `<button onclick="unlockYear(${y})">Unlock Academic Year ${y}</button>` : ''}`}<p>Paid: <strong>${money(pd)}</strong> · Outstanding: <strong>${money(due)}</strong> · Total estimated / assigned: ${money(pd + due)}</p><div class="bar"><i style="width:${pd + due ? pd / (pd + due) * 100 : 0}%"></i></div><div class="grid">${Object.keys(TERMS).map(t => {
            const a = l.filter(b => b.term === t);
            return `<div class="card"><h3>${t}</h3><small>${TERMS[t]}</small><p class="muted">${t === 'Summer Intake' ? 'Fee to be confirmed' : 'Estimated tuition: ฿40,000'}</p><p>Paid: ${money(sum(a.filter(b => b.paid)))}<br>Remaining: ${money(sum(a.filter(b => !b.paid)))}</p>${a.map(me.role === 'staff' ? lineS : line).join('') || '<p class="muted">No assigned fees yet.</p>'}</div>`;
        }).join('')}</div></div>`;
    }).join('');
}
// ============================================================================
// 14 — Staff page templates
// ============================================================================
const S = {
    Students: () => {
        if (sel) {
            const u = U(sel), l = D.bills.filter(b => b.sid === u.id);
            return `<button class="secondary" onclick="selectStudent(null)">Back to all students</button><div class="card"><h2>${esc(u.name)}</h2><p>${esc(u.email)}<br>Major: ${esc(u.major)} · Room ${u.building}-${u.room}${u.passport ? ' · Passport ' + esc(u.passport) : ''}</p><strong>Outstanding ${money(sum(pend(l)))}</strong></div>
<div class="card"><h2>Send a reminder</h2><form onsubmit="sendNote(event)"><label for="nmsg">Message</label><input id="nmsg" required maxlength="200"><label><input type="checkbox" id="nurg" checked> Mark as urgent</label><div class="actions"><button type="submit" value="app">Send in-app reminder</button><button type="submit" value="email" class="secondary">Send email reminder</button><button type="submit" value="both">Send both</button></div><small>Email opens Gmail; click Send there to deliver.</small></form></div>
<div class="card"><h2>Bills by academic year</h2>${yearView(l)}</div><div class="card"><h2>Monthly dormitory bills</h2>${l.filter(b => b.category === 'Dormitory').map(lineS).join('') || 'No dorm bills yet.'}</div>
<div class="card"><h2>Reminder history</h2>${D.notes.filter(x => x.sid === u.id).sort((a, b) => b.id - a.id).map(x => `<div class="note ${x.urgent ? '' : 'n'}"><small>${esc(x.date)} · ${x.read ? 'Read' : 'Unread'}</small><p>${esc(x.msg)}</p></div>`).join('') || 'No reminders sent yet.'}</div><div class="card"><h2>Issue a tuition bill</h2><p>Use Dorm Bills to issue monthly dormitory charges.</p><form onsubmit="addBill(event)"><label for="name">Bill name</label><input id="name" required maxlength="80"><div class="two"><div><label for="category">Category</label><select id="category"><option value="Tuition">Tuition</option></select></div><div><label for="year">Academic year</label><select id="year">${yearOptions()}</select><label for="term">Academic period</label><select id="term">${Object.keys(TERMS).map(t => `<option value="${t}">${t}</option>`).join('')}</select></div><div><label for="amount">Amount (THB)</label><input id="amount" type="number" value="40000" min="0.01" step="0.01" required></div><div><label for="due">Due date</label><input id="due" type="date" required value="${dateOffset(7)}"></div></div><div class="actions"><button>Issue bill</button></div></form></div>`;
        }
        const stu = D.users.filter(u => u.role === 'student' && (u.name + u.email + u.room).toLowerCase().includes(q.toLowerCase())), all = D.bills.filter(b => !b.paid && !b.advance && !locked(b));
        return `<div class="grid"><div class="card">Students<h2>${D.users.filter(u => u.role === 'student').length}</h2></div><div class="card">Outstanding<h2>${money(sum(all))}</h2></div><div class="card">Home-leave notices<h2>${D.leaves.length}</h2><button class="secondary" onclick="go('Dorm Bills')">Open Dorm Bills</button></div><div class="card">Overdue bills<h2>${all.filter(b => days(b) < 0).length}</h2><button class="secondary" onclick="remindOverdue()">Remind all overdue</button></div></div>
<div class="card"><label for="q">Search name, email or room</label><input id="q" value="${esc(q)}" oninput="searchRefresh(this,'q')">${stu.map(u => {
            const l = D.bills.filter(b => b.sid === u.id), o = l.filter(b => !b.paid && days(b) < 0).length;
            return `<div class="line"><div><strong>${esc(u.name)}</strong><br><small>${esc(u.email)} · Room ${u.building}-${u.room} · ${esc(u.major)}</small></div><div><strong>${money(sum(pend(l)))}</strong> ${o ? `<span class="tag late">${o} overdue</span>` : ''}</div><button onclick="selectStudent('${u.id}')">View bills</button></div>`;
        }).join('') || '<p>No students found.</p>'}</div>`;
    },
    Receipts: () => {
        const l = D.bills.filter(b => {
            const u = U(b.sid) || {};
            return b.paid && ((u.name || '') + (u.email || '') + (b.ref || '') + b.name).toLowerCase().includes(q2.toLowerCase());
        });
        return `<div class="card"><label for="q2">Search by name, email or receipt no.</label><input id="q2" value="${esc(q2)}" oninput="searchRefresh(this,'q2')"><h2>All payment receipts</h2>${l.map(b => `<div class="line"><div><strong>${esc(U(b.sid)?.name || 'Unknown')}</strong><br><small>${esc(b.name)} · ${esc(b.method || '')} · ${esc(b.ref || '')}</small></div><strong>${money(total(b))}</strong><button onclick="receipt(${b.id})">${b.proof ? 'View submitted receipt' : 'Awaiting photo'}</button></div>`).join('') || 'No payments yet.'}</div>`;
    },
    Announcements: () => `<div class="card"><h2>Post an announcement</h2><form onsubmit="addAnn(event)"><label for="atitle">Title</label><input id="atitle" required maxlength="80"><label for="amsg">Message</label><input id="amsg" required maxlength="300"><div class="actions"><button>Post</button></div></form></div><div class="card"><h2>Posted</h2>${D.ann.map(a => `<div class="line"><div><strong>${esc(a.title)}</strong><br><small>${esc(a.msg)}</small></div><button class="secondary" onclick="D.ann=D.ann.filter(x=>x.id!==${a.id});save();render()">Delete</button></div>`).join('') || 'None.'}<div class="actions"><button class="secondary" onclick="if(confirm('Reset all demo data and accounts?')){localStorage.clear();location.reload()}">Reset demo data</button></div></div>`
};
// ============================================================================
// 15 — Staff reminders and bill management
// ============================================================================
// ---------- actions ----------
const note = (sid, msg, urg) => D.notes.push({ id: nid(), sid, msg, urgent: urg, date: dateOffset(0), read: false });
function openReminderEmail(sid, msg, subject = 'KBU OnePay payment reminder') {
    const u = U(sid);
    if (!u || !u.email)
        return alert('No registered student email.');
    const body = `Dear ${u.name},\n\n${msg}\n\nPlease check your KBU OnePay account for details.\n\nBest regards,\nKBU OnePay Finance Team`;
    const url = 'https://mail.google.com/mail/?' + new URLSearchParams({ view: 'cm', fs: '1', to: u.email, su: subject, body }).toString();
    window.open(url, '_blank', 'noopener,noreferrer');
}
function sendNote(e) {
    e.preventDefault();
    const mode = e.submitter?.value || 'app', msg = $('nmsg').value, urg = $('nurg').checked, sid = sel;
    if (mode !== 'email') {
        note(sid, msg, urg);
        save();
    }
    if (mode !== 'app')
        openReminderEmail(sid, msg, urg ? 'Urgent: KBU OnePay reminder' : undefined);
    if (mode !== 'email')
        render();
    if (mode === 'app')
        alert('In-app reminder saved.');
}
function remind(id, email = false) {
    const b = D.bills.find(x => x.id === id);
    if (!b)
        return;
    const msg = `Payment reminder: ${b.name} (${periodLabel(b)}). Amount: ${money(total(b))}. Due date: ${b.due}. Status: ${status(b)}.${b.category === 'Dormitory' ? ' Late fee: ' + money(late(b)) + ' (THB 50/day after deadline).' : ' No late payment penalty.'} Please check your payment details.`;
    note(b.sid, msg, true);
    save();
    if (email)
        openReminderEmail(b.sid, msg);
    else
        alert('In-app reminder saved.');
}
function remindOverdue() {
    const ids = [...new Set(D.bills.filter(b => !b.paid && !b.advance && !locked(b) && days(b) < 0).map(b => b.sid))];
    if (!ids.length)
        return alert('No overdue students.');
    if (!confirm(`Send urgent reminders to ${ids.length} student(s)?`))
        return;
    ids.forEach(s => note(s, 'Urgent: you have overdue bills. Please pay as soon as possible.', true));
    save();
    alert('Reminders sent.');
}
function addBill(e) {
    e.preventDefault();
    if (/student\s+activity\s+fees?/i.test($('name').value))
        return alert('Student activity fees are not supported.');
    const existing = D.bills.find(b => b.sid === sel && b.category === 'Tuition' && (b.year || 1) === Number($('year').value) && b.term === $('term').value);
    if (existing && !existing.advance)
        return alert('A tuition bill already exists for this period.');
    if (existing && existing.paid)
        return alert('This period is already paid.');
    const data = { sid: sel, name: $('name').value, category: 'Tuition', term: $('term').value, year: Number($('year').value), amount: Number($('amount').value), due: $('due').value, paid: false, advance: false };
    if (existing)
        Object.assign(existing, data);
    else
        D.bills.push({ id: nid(), ...data });
    save();
    render();
}
function addAnn(e) {
    e.preventDefault();
    D.ann.unshift({ id: nid(), title: $('atitle').value, msg: $('amsg').value, date: dateOffset(0) });
    save();
    render();
}
function toggle(id) {
    const b = D.bills.find(x => x.id === id);
    const fee = late(b);
    b.paid = !b.paid;
    b.lateFee = b.paid ? fee : 0;
    if (!b.paid) {
        delete b.method;
        delete b.ref;
        delete b.paidAt;
        delete b.proof;
    }
    else {
        b.method = 'Marked paid by staff';
        b.ref = 'STAFF-' + id;
        b.paidAt = new Date().toLocaleString();
    }
    save();
    render();
}
function del(id) {
    if (confirm('Delete this bill?')) {
        D.bills = D.bills.filter(x => x.id !== id);
        save();
        render();
    }
}
// ============================================================================
// 16 — Receipt upload, confirmation and download
// ============================================================================
function proofHtml(b) {
    return `<div class="card"><h3>Payment receipt photo</h3>${b.proof ? `<img class="proof" src="${esc(b.proof)}" alt="Uploaded payment receipt"><p>Receipt photo attached (not verified)</p>` : '<p>No receipt photo attached.</p>'}${me.role === 'student' ? `<label for="proofFile">Upload receipt photo (JPEG, PNG, WebP)</label><input id="proofFile" type="file" accept="image/jpeg,image/png,image/webp" onchange="uploadProof(${b.id},this)"><div id="proofPreview"></div><button id="proofConfirm" disabled onclick="confirmProof(${b.id})">Confirm &amp; submit receipt</button>` : ''}</div>`;
}
let pendingProof = null;
function uploadProof(id, input) {
    pendingProof = null;
    $('proofConfirm').disabled = true;
    $('proofPreview').innerHTML = '';
    const b = D.bills.find(x => x.id === id), f = input.files[0];
    if (!f || !b || b.sid !== me.id || !b.paid)
        return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type) || f.size > 10 * 1024 * 1024)
        return alert('Choose a JPEG, PNG or WebP image under 10 MB.');
    const reader = new FileReader();
    reader.onload = () => {
        const img = new Image();
        img.onload = () => {
            if (!modal.open || $('proofFile') !== input || input.files[0] !== f)
                return;
            const c = document.createElement('canvas'), scale = Math.min(1, 1600 / Math.max(img.width, img.height));
            c.width = Math.max(1, Math.round(img.width * scale));
            c.height = Math.max(1, Math.round(img.height * scale));
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            pendingProof = { id, data: c.toDataURL('image/jpeg', .85) };
            $('proofPreview').innerHTML = `<img class="proof" src="${pendingProof.data}" alt="Receipt preview"><p>Preview only. Confirm to send to staff.</p>`;
            $('proofConfirm').disabled = false;
        };
        img.onerror = () => alert('Invalid image');
        img.src = reader.result;
    };
    reader.readAsDataURL(f);
}
function confirmProof(id) {
    const b = D.bills.find(x => x.id === id);
    if (!pendingProof || pendingProof.id !== id || !b || b.sid !== me.id || !b.paid)
        return;
    const old = b.proof;
    b.proof = pendingProof.data;
    try {
        localStorage.setItem(KEY, JSON.stringify(D));
    }
    catch {
        b.proof = old;
        return alert('Storage is full. Receipt not submitted.');
    }
    pendingProof = null;
    modal.close();
    home();
    alert('Receipt submitted to staff.');
}
function receipt(id) {
    pendingProof = null;
    let b = D.bills.find(x => x.id === id);
    if (!b || !b.paid)
        return;
    $('modalContent').innerHTML = `<h2>Demo receipt</h2><span class="tag paid">Payment recorded</span><div class="amount">${money(total(b))}</div><p><strong>${esc(U(b.sid)?.name || '')}</strong><br>${esc(b.name)}<br>${esc(b.method || '')}<br>${esc(b.paidAt || '')}<br>${esc(b.ref || '')}</p><p class="notice">Not an official KBU receipt.</p>${proofHtml(b)}<div class="actions">${me.role === 'student' ? '<button class="secondary" onclick="modal.close();home()">Done · Overview</button>' : ''}<button onclick="downloadReceipt(${id})">Download</button><button class="secondary" onclick="print()">Print</button></div>`;
    show();
}
function downloadReceipt(id) {
    const b = D.bills.find(x => x.id === id);
    if (!b || !b.paid)
        return;
    const html = `<!doctype html><html><meta charset="utf-8"><title>KBU OnePay receipt</title><body style="font:16px Arial;max-width:800px;margin:40px auto;padding:20px"><h1>KBU OnePay — Demo receipt</h1><p>Not an official KBU receipt.</p><p>${esc(U(b.sid)?.name || '')}<br>${esc(b.name)}<br>${money(total(b))}<br>${esc(b.method || '')}<br>${esc(b.paidAt || '')}<br>${esc(b.ref || '')}</p><h2>Submitted payment evidence</h2>${b.proof ? `<img style="max-width:100%;height:auto" src="${esc(b.proof)}" alt="Payment receipt photo">` : '<p>No photo submitted.</p>'}</body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = (b.ref || 'receipt') + '.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// ============================================================================
// 17 — Expense calculator
// ============================================================================
function split() {
    let [r, e, w, p, a, b] = ['rent', 'electric', 'water', 'period', 'a', 'b'].map(k => Number($(k).value));
    if ([r, e, w, p, a, b].some(x => !Number.isFinite(x) || x < 0) || p < 1 || a > p || b > p || ![p, a, b].every(Number.isInteger)) {
        $('result').innerHTML = '<p class="notice">Enter valid amounts and occupancy days within the billing period.</p>';
        return;
    }
    let u = e + w, total = Math.round((r + u) * 100), share = Math.round((r / 2 + u * (a + b ? a / (a + b) : .5)) * 100);
    $('result').innerHTML = `<div class="grid"><div class="card">Roommate A<h2>${money(share / 100)}</h2></div><div class="card">Roommate B<h2>${money((total - share) / 100)}</h2></div></div><strong>Total: ${money(total / 100)}</strong>`;
}
// ============================================================================
// 18 — Password reset and profile management
// ============================================================================
async function doReset(e) {
    e.preventDefault();
    const st = arole === 'staff', u = D.users.find(x => x.email === $('f_email').value.trim().toLowerCase() && x.role === arole);
    if (!u || (st ? $('f_name').value.trim().toLowerCase() !== u.name.toLowerCase() : ($('f_room').value.trim() !== u.room || $('f_major').value !== u.major)))
        return fail('Details do not match our records.');
    if ($('f_pw').value !== $('f_pw2').value)
        return fail('Passwords do not match.');
    u.pw = await hash($('f_pw').value);
    save();
    alert('OK');
    amode = 'login';
    authView();
}
const prof = () => {
    const s = me.role === 'student';
    return `<div class="card"><h2>Your details</h2><form onsubmit="saveProf(event)"><label for="p_name">Full name</label><input id="p_name" required maxlength="80" value="${esc(me.name)}"><p class="muted">${esc(me.email)}</p>${s ? `<label for="p_major">Major</label>${majorSel('p_major', me.major)}<label for="p_pass">Passport (optional)</label><input id="p_pass" maxlength="15" value="${esc(me.passport || '')}"><div class="two"><div><label for="p_bld">Dorm building</label><select id="p_bld">${'ABCDE'.split('').map(c => `<option ${c === me.building ? 'selected' : ''}>${c}</option>`).join('')}</select></div><div><label for="p_room">Room number</label>${roomIn('p_room', me.room)}</div></div>` : ''}<div class="err" id="err"></div><div class="actions"><button>Save changes</button></div></form></div><div class="card"><h2>Change password</h2><form onsubmit="chPw(event)"><label for="o_pw">Current password</label><input id="o_pw" type="password" required><label for="n_pw">New password</label><input id="n_pw" type="password" required minlength="8"><div class="err" id="err2"></div><div class="actions"><button>Change password</button></div></form></div>`;
};
P.Profile = prof;
S.Profile = prof;
function saveProf(e) {
    e.preventDefault();
    if (me.role === 'student') {
        const r = $('p_room').value.trim();
        if (!ROOM_OK(r))
            return fail('Room number must be 3 to 4 digits.');
        Object.assign(me, { major: $('p_major').value, passport: $('p_pass').value.trim(), building: $('p_bld').value, room: r });
    }
    me.name = $('p_name').value.trim();
    save();
    render();
}
async function chPw(e) {
    e.preventDefault();
    if (me.pw !== await hash($('o_pw').value)) {
        const x = $('err2');
        x.textContent = 'Current password is incorrect.';
        x._o = undefined;
        return tr(x);
    }
    me.pw = await hash($('n_pw').value);
    save();
    alert('OK');
    render();
}
// ----- dorm (student) -----
P.Dorm = () => {
    const o = D.users.filter(u => u.role === 'student' && u.id !== me.id && u.building === me.building && u.room === me.room), l = mine().filter(b => b.category === 'Dormitory'), lv = D.leaves.filter(x => x.sid === me.id);
    return `<div class="card"><h2>Your room</h2><p><strong>Building ${esc(me.building)} · Room ${esc(me.room)}</strong><br>Roommate: ${o.map(u => esc(u.name)).join(', ') || '<span class="muted">No roommate registered yet.</span>'}</p></div>
<div class="card"><h2>Monthly dorm bills</h2><p>Issued on the 25th · Due on the 5th of next month · Reminder on the 4th · ฿50/day from the 6th.</p><p>Room rent: ฿2,600/month · Your share: ฿1,300/month before utilities.</p><p class="muted">Staff calculate each roommate's share and send it to your room. You only see the amount to pay.</p>${l.slice().sort((a, b) => (b.month || '').localeCompare(a.month || '')).map(line).join('') || 'No dorm bills yet.'}</div>
<div class="card"><h2>Going home during school break</h2><p class="muted">Tell staff before you leave. You will pay the dorm rent share only. Your roommate pays the electricity and water.</p><form onsubmit="addLeave(event)"><div class="two"><div><label for="l_from">From</label><input id="l_from" type="date" required value="${dateOffset(7)}"></div><div><label for="l_to">To</label><input id="l_to" type="date" required value="${dateOffset(30)}"></div></div><label for="l_note">Note (optional)</label><input id="l_note" maxlength="100"><div class="actions"><button>Notify staff</button></div></form>${lv.map(x => `<div class="line"><div><strong>${esc(x.from)} → ${esc(x.to)}</strong><br><small>${esc(x.note || '')}</small></div><button class="secondary sm" onclick="D.leaves=D.leaves.filter(y=>y.id!==${x.id});save();render()">Delete</button></div>`).join('')}</div>`;
};
function addLeave(e) {
    e.preventDefault();
    const f = $('l_from').value, t = $('l_to').value;
    if (t < f)
        return alert('End date must be after start date.');
    D.leaves.push({ id: nid(), sid: me.id, from: f, to: t, note: $('l_note').value.trim(), date: dateOffset(0) });
    save();
    alert('OK');
    render();
}
// ============================================================================
// 20 — Staff dormitory billing
// ============================================================================
// ----- dorm (staff) -----
const rooms = () => [...new Set(D.users.filter(u => u.role === 'student').map(u => u.building + '-' + u.room))].sort();
const occ = r => D.users.filter(u => u.role === 'student' && u.building + '-' + u.room === r);
const dsel = { r: '', leave: '', occupancy: 2, single: '', rent: 2600, el: 1000, wa: 200, due: '', month: dateOffset(0).slice(0, 7) }, r2 = v => Math.round(v * 100) / 100;
function dormCalc() {
    const all = occ(dsel.r), o = Number(dsel.occupancy) === 1 ? all.filter(x => x.id === (dsel.single || all[0]?.id)) : all, u = (+dsel.el || 0) + (+dsel.wa || 0), h = (+dsel.rent || 0) / 2, R = 'Room ' + dsel.r + ': ';
    if (Number(dsel.occupancy) === 1)
        return o.map(x => ({ u: x, amt: r2(2600 + u), detail: R + 'single occupancy: full rent + all utilities' }));
    return o.map(x => x.id === dsel.leave ? { u: x, amt: r2(h), detail: R + 'rent share only (went home during break)' } : dsel.leave ? { u: x, amt: r2(h + u), detail: R + 'rent share + all electricity and water (roommate went home)' } : { u: x, amt: r2(h + u / 2), detail: R + 'rent share + half of electricity and water' });
}
function dormPreview() {
    const p = $('dprev');
    if (!p)
        return;
    p.innerHTML = dormCalc().map(c => `<div class="line"><div><strong>${esc(c.u.name)}</strong><br><small>${esc(c.detail)}</small></div><strong>${money(c.amt)}</strong></div>`).join('') || '<p>No students registered in this room.</p>';
    tr(p);
}
function dset(k, v) {
    dsel[k] = v;
    if (k === 'r') {
        dsel.leave = '';
        dsel.single = '';
        dsel.occupancy = occ(v).length === 1 ? 1 : 2;
        render();
    }
    else if (k === 'occupancy') {
        dsel.leave = '';
        render();
    }
    else if (k === 'month') {
        if (/^\d{4}-\d{2}$/.test(v))
            render();
    }
    else
        dormPreview();
}
S['Dorm Bills'] = () => {
    const rs = rooms();
    if (!rs.includes(dsel.r)) {
        dsel.r = rs[0] || '';
        dsel.occupancy = occ(dsel.r).length === 1 ? 1 : 2;
        dsel.single = '';
    }
    dsel.due = dormDates(dsel.month).due;
    const o = occ(dsel.r);
    if (!o.some(u => u.id === dsel.leave))
        dsel.leave = '';
    setTimeout(dormPreview, 0);
    const inp = (k, l, t = 'number') => `<div><label for="d_${k}">${l}</label><input id="d_${k}" type="${t}" ${t === 'number' ? 'min="0" step="0.01"' : ''} value="${esc(dsel[k])}" oninput="dset('${k}',this.value)"></div>`;
    return `<div class="card"><h2>Home-leave notices</h2>${D.leaves.slice().reverse().map(l => {
        const u = U(l.sid);
        return `<div class="line"><div><strong>${esc(u?.name || '')}</strong><br><small>${u ? `Room ${esc(u.building + '-' + u.room)}` : ''} · ${esc(l.from)} → ${esc(l.to)}${l.note ? ' · ' + esc(l.note) : ''}</small></div><div class="actions"><button class="sm" onclick="useLeave(${l.id})">Use in bill</button><button class="secondary sm" onclick="D.leaves=D.leaves.filter(y=>y.id!==${l.id});save();render()">Dismiss</button></div></div>`;
    }).join('') || '<p class="muted">No notices.</p>'}</div>
<div class="card"><h2>Issue dorm bills for a room</h2><div class="two"><div><label for="d_r">Room</label><select id="d_r" onchange="dset('r',this.value)">${rs.map(r => `<option value="${r}" ${r === dsel.r ? 'selected' : ''}>${r}</option>`).join('')}</select></div>${inp('month', 'Billing month', 'month')}<div><label>Issue date / Due date</label><input readonly value="${dormDates(dsel.month).issue} / ${dormDates(dsel.month).due}"></div><div><label>Monthly room rent (THB)</label><input value="2600" readonly><small>${Number(dsel.occupancy) === 1 ? "THB 2,600 per student" : "THB 1,300 per roommate"}</small></div>${inp('el', 'Electricity (THB)')}${inp('wa', 'Water (THB)')}</div>
<label>Room occupancy</label><select onchange="dset('occupancy',this.value)"><option value="1" ${Number(dsel.occupancy) === 1 ? 'selected' : ''}>Single occupancy (1 student)</option><option value="2" ${Number(dsel.occupancy) === 2 ? 'selected' : ''}>Double occupancy (2 students)</option></select>${Number(dsel.occupancy) === 1 ? `<label>Resident to bill</label><select onchange="dset('single',this.value)">${o.map(u => `<option value="${u.id}" ${u.id === (dsel.single || o[0]?.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>` : ''}<div ${Number(dsel.occupancy) === 1 ? 'hidden' : ''}><label for="d_leave">Who went home during the break?</label><select id="d_leave" onchange="dset('leave',this.value)"><option value="">Nobody (split 50-50)</option>${o.map(u => `<option value="${u.id}" ${u.id === dsel.leave ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div><div id="dprev"></div><div class="actions"><button onclick="sendDorm()">Send dorm bills</button></div></div>`;
};
function useLeave(id) {
    const l = D.leaves.find(x => x.id === id), u = U(l.sid);
    dsel.r = u.building + '-' + u.room;
    dsel.occupancy = 2;
    dsel.single = '';
    dsel.leave = u.id;
    render();
}
function sendDorm() {
    if (Number(dsel.occupancy) === 2 && occ(dsel.r).length !== 2)
        return alert('Double occupancy requires two registered students in this room.');
    const c = dormCalc();
    if (!c.length)
        return alert('No students in this room.');
    if (!dsel.due || !/^\d{4}-\d{2}$/.test(dsel.month))
        return alert('Choose a billing month and due date.');
    if ([dsel.el, dsel.wa].some(v => !Number.isFinite(Number(v)) || Number(v) < 0))
        return alert('Enter valid utility amounts.');
    if (c.some(x => D.bills.some(b => b.sid === x.u.id && b.category === 'Dormitory' && b.month === dsel.month)))
        return alert('A dorm bill already exists for this month.');
    c.forEach(x => {
        D.bills.push({ id: nid(), sid: x.u.id, name: 'Dormitory ' + monthLabel(dsel.month), category: 'Dormitory', month: dsel.month, amount: x.amt, ...dormDates(dsel.month), paid: false, detail: x.detail });
        if (dormDates(dsel.month).issue <= dateOffset(0))
            note(x.u.id, `New dorm bill for ${monthLabel(dsel.month)}: ${money(x.amt)}, due ${dsel.due}.`, false);
    });
    if (dsel.leave)
        D.leaves = D.leaves.filter(l => l.sid !== dsel.leave);
    dsel.leave = '';
    save();
    alert('OK');
    render();
}
// ============================================================================
// 21 — Payment simulation and QR display
// ============================================================================
// ----- payment -----
const BANKS = ['Krungthai', 'Kasikornbank', 'SCB', 'Bangkok Bank', 'Krungsri'], METHODS = [...BANKS.map(b => 'Thai QR / ' + b), 'International bank transfer', 'International card', 'Counter Service'];
const qrSvg = t => {
    const q = qrcode(0, 'M');
    q.addData(t);
    q.make();
    return q.createSvgTag(4, 2);
};
function pay(id) {
    const b = D.bills.find(x => x.id === id);
    if (!b || b.paid || locked(b) || me.role !== 'student' || b.sid !== me.id)
        return;
    $('modalContent').innerHTML = `<h2>Pay ${esc(b.name)}</h2><small>${esc(periodLabel(b))}</small><p>Amount to pay</p>${late(b) ? `<p>Base: ${money(b.amount)} · Late fee: ${money(late(b))} (฿50/day)</p>` : ''}<div class="amount">${money(total(b))}</div><label for="method">Payment option</label><select id="method" onchange="payPanel(${id})">${METHODS.map(m => `<option value="${m}">${m}</option>`).join('')}</select><div id="ppanel"></div><div class="notice">Simulation only. No money will be transferred.</div><div class="actions"><button onclick="complete(${id})">Confirm payment</button></div>`;
    payPanel(id);
    show();
}
function payPanel(id) {
    const b = D.bills.find(x => x.id === id), m = $('method').value, p = $('ppanel'), ref = 'OP' + String(b.id).slice(-8), amt = total(b).toFixed(2);
    p.innerHTML = m.startsWith('Thai QR') ? `<div class="qr">${qrSvg(`KBU-ONEPAY-DEMO|${m}|${ref}|THB ${amt}`)}<strong>Scan to pay</strong><small>Open your banking app and scan this QR code to pay.</small></div><small class="muted">Demo QR for the prototype. It is not linked to a real bank account.</small>`
        : m === 'International bank transfer' ? `<div class="qr kv"><span>Account name</span><strong>KBU Finance (demo)</strong><span>Account no.</span><strong>000-0-00000-0</strong><span>SWIFT</span><strong>DEMOTHBK</strong><span>Reference</span><strong>${ref}</strong></div>`
            : m === 'International card' ? `<p class="muted">Card payment is planned for the next version.</p>` : `<div class="qr">${qrSvg('KBU-ONEPAY-COUNTER|' + ref + '|THB ' + amt)}<strong>${ref}</strong><small>Show this code at the counter.</small></div>`;
    tr(p);
}
function complete(id) {
    let b = D.bills.find(x => x.id === id);
    if (!b || b.paid || locked(b) || me.role !== 'student' || b.sid !== me.id)
        return;
    b.lateFee = late(b);
    b.paid = true;
    b.method = $('method').value;
    b.ref = 'DEMO-' + Date.now();
    b.paidAt = new Date().toLocaleString();
    save();
    modal.close();
    render();
    receipt(id);
}
// Synchronize the local demo between student and staff tabs on the same origin.
window.addEventListener('storage', e => {
    if (e.key !== KEY || !e.newValue)
        return;
    try {
        D = JSON.parse(e.newValue);
        if (me) {
            me = U(me.id);
            if (!me)
                return logout();
            if (me.role === 'student' && myNotes().some(x => !x.read))
                notificationOpen = true;
            if (!modal.open)
                render();
            else if (me.role === 'student')
                $('count').textContent = myNotes().filter(x => !x.read).length + urgent().length;
        }
    }
    catch { }
});
(async () => {
    try {
        D = JSON.parse(localStorage.getItem(KEY));
    }
    catch { }
    if (!D) {
        D = await seed();
        save();
    }
    D.leaves = D.leaves || [];
    D.users.filter(u => u.role === 'student').forEach(u => {
        u.program = u.program || (['Laws', 'Psychology', 'Nursing Science', 'Sport Science'].includes(u.major) ? 'Thai Program' : 'International Program');
    });
    D.bills = D.bills.filter(b => b.category !== 'Other Fees' && !/student\s+activity\s+fees?/i.test(b.name));
    D.bills.forEach(b => {
        if (b.category === 'Dormitory') {
            if (!b.month && /December/i.test(b.name))
                b.month = b.due.slice(0, 4) + '-12';
            if (!b.month)
                b.month = currentBillMonth();
            Object.assign(b, dormDates(b.month));
            delete b.term;
            delete b.year;
        }
        else {
            b.year = b.year || 1;
            b.lateFee = 0;
            if (!b.paid && b.amount === 25000)
                b.amount = 40000;
        }
    });
    D.users.forEach(ensureTuition);
    save();
    let id = null;
    try {
        id = sessionStorage.getItem(SES);
    }
    catch { }
    const u = id && U(id);
    u ? start(u, true) : authView();
})();
