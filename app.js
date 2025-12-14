let currentUser = null;
let serverSessionToken = null;
let lastGoogleCredential = null;
let otpEmail = null;

const STORAGE_KEYS = {
    USERS: 'ulimi_users',
    LISTINGS: 'ulimi_listings',
    INQUIRIES: 'ulimi_inquiries',
    PRICES: 'ulimi_prices',
    LOANS: 'ulimi_loans',
    INSURANCE: 'ulimi_insurance',
    CHATS: 'ulimi_chats'
};

let currentChatId = null;

function nowIso() {
    return new Date().toISOString();
}

function getOtherUserId(thread, myUserId) {
    return thread.userIds.find(id => id !== myUserId);
}

function ensureChatThread(userA, userB, listingId) {
    const a = String(userA);
    const b = String(userB);
    const chats = getChats();
    const existing = chats.find(t => t.type === 'dm' && t.userIds.includes(a) && t.userIds.includes(b) && t.userIds.length === 2);
    if (existing) {
        if (listingId && !existing.listingId) existing.listingId = listingId;
        saveChats(chats);
        return existing;
    }

    const thread = {
        id: uid('chat'),
        type: 'dm',
        userIds: [a, b],
        listingId: listingId || null,
        messages: [],
        createdAt: nowIso(),
        updatedAt: nowIso()
    };
    chats.unshift(thread);
    saveChats(chats);
    return thread;
}

function startChatFromListing(listingId) {
    if (!requireAuth()) return;
    const listing = getListings().find(l => l.id === listingId);
    if (!listing) return;
    if (listing.sellerUserId === currentUser.id) {
        showChat();
        return;
    }
    const thread = ensureChatThread(currentUser.id, listing.sellerUserId, listingId);
    currentChatId = thread.id;
    showChat();
}

function showChat() {
    if (!requireAuth()) return;
    setNavUser();
    renderChatThreads();

    const chats = getChats();
    const myThreads = chats.filter(t => Array.isArray(t.userIds) && t.userIds.includes(currentUser.id));
    if (!currentChatId && myThreads.length) currentChatId = myThreads[0].id;
    renderChatConversation(currentChatId);
    showSection('chatSection');
}

function renderChatThreads() {
    const chats = getChats().filter(t => Array.isArray(t.userIds) && t.userIds.includes(currentUser.id));
    const users = getUsers();

    const box = byId('chatThreads');
    if (!box) return;

    if (chats.length === 0) {
        box.innerHTML = `<div class="text-muted">No conversations yet.</div>`;
        return;
    }

    const sorted = chats.slice().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    box.innerHTML = sorted.map(t => {
        const otherId = getOtherUserId(t, currentUser.id);
        const otherUser = users.find(u => u.id === otherId);
        const otherProfile = getUserProfile(otherUser);
        const title = otherProfile.businessName || otherUser?.name || 'User';
        const lastMsg = (t.messages || []).slice(-1)[0];
        const snippet = lastMsg ? String(lastMsg.text || '').slice(0, 55) : 'No messages yet';
        const active = t.id === currentChatId ? 'active' : '';
        return `
            <div class="chat-thread ${active} mb-2" onclick="openChatThread('${escapeAttr(t.id)}')">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <div class="fw-semibold">${escapeHtml(title)}</div>
                    <div class="small text-muted">${escapeHtml(formatDate(t.updatedAt))}</div>
                </div>
                <div class="small text-muted mt-1">${escapeHtml(snippet)}</div>
            </div>
        `;
    }).join('');
}

function openChatThread(threadId) {
    currentChatId = threadId;
    renderChatThreads();
    renderChatConversation(threadId);
}

function renderChatConversation(threadId) {
    const chats = getChats();
    const thread = chats.find(t => t.id === threadId);
    const users = getUsers();

    const empty = byId('chatEmpty');
    const messagesBox = byId('chatMessages');
    const composeForm = byId('chatComposeForm');
    const headerTitle = byId('chatHeaderTitle');
    const headerMeta = byId('chatHeaderMeta');

    if (!thread) {
        if (empty) empty.classList.remove('d-none');
        if (messagesBox) messagesBox.classList.add('d-none');
        if (composeForm) composeForm.classList.add('d-none');
        if (headerTitle) headerTitle.innerHTML = `<i class="fa-solid fa-message me-2"></i>Select a conversation`;
        if (headerMeta) headerMeta.textContent = '';
        return;
    }

    const otherId = getOtherUserId(thread, currentUser.id);
    const otherUser = users.find(u => u.id === otherId);
    const otherProfile = getUserProfile(otherUser);
    const title = otherProfile.businessName || otherUser?.name || 'User';
    if (headerTitle) headerTitle.innerHTML = `<i class="fa-solid fa-message me-2"></i>${escapeHtml(title)}`;

    const metaParts = [];
    if (otherProfile.location) metaParts.push(otherProfile.location);
    if (otherProfile.phone) metaParts.push(otherProfile.phone);
    if (headerMeta) headerMeta.textContent = metaParts.join(' • ');

    if (empty) empty.classList.add('d-none');
    if (messagesBox) messagesBox.classList.remove('d-none');
    if (composeForm) composeForm.classList.remove('d-none');

    const msgs = (thread.messages || []).slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    messagesBox.innerHTML = msgs.map(m => {
        const me = m.fromUserId === currentUser.id;
        const rowClass = me ? 'chat-row me' : 'chat-row';
        const sender = users.find(u => u.id === m.fromUserId);
        const senderName = me ? 'You' : (getUserProfile(sender).businessName || sender?.name || 'User');
        return `
            <div class="${rowClass}">
                <div class="chat-bubble">
                    <div>${escapeHtml(m.text)}</div>
                    <div class="chat-meta">${escapeHtml(senderName)} • ${escapeHtml(formatDate(m.createdAt))}</div>
                </div>
            </div>
        `;
    }).join('');

    messagesBox.scrollTop = messagesBox.scrollHeight;
}

function formatDate(iso) {
    try {
        return new Date(iso).toLocaleString();
    } catch {
        return String(iso);
    }
}

function formatMoney(amount, currency) {
    const a = Number(amount);
    if (!Number.isFinite(a)) return `${amount} ${currency || ''}`.trim();
    return `${a.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency || ''}`.trim();
}

function uid(prefix) {
    return `${prefix}_${Math.random().toString(16).slice(2)}_${Date.now().toString(16)}`;
}

function loadJson(key, fallback) {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    try {
        return JSON.parse(raw);
    } catch {
        return fallback;
    }
}

function saveJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
}

function ensureSeedData() {
    const users = loadJson(STORAGE_KEYS.USERS, null);
    if (!users) {
        saveJson(STORAGE_KEYS.USERS, [
            { id: 'u_admin', name: 'Ulimi Admin', email: 'admin@ulimi.local', password: 'admin123', role: 'admin', createdAt: nowIso(), profile: { businessName: 'Ulimi', phone: '', location: '', avatarUrl: '', bio: '', verificationInfo: '' } },
            { id: 'u_farmer', name: 'Demo Farmer', email: 'farmer@ulimi.local', password: 'farmer123', role: 'farmer', createdAt: nowIso(), profile: { businessName: 'Demo Farmer', phone: '+265 000 000 000', location: 'Lilongwe', avatarUrl: '', bio: 'Maize and beans supplier. Pickup or delivery.', verificationInfo: 'Cooperative member' } },
            { id: 'u_buyer', name: 'Demo Buyer', email: 'buyer@ulimi.local', password: 'buyer123', role: 'buyer', createdAt: nowIso(), profile: { businessName: 'Demo Buyer', phone: '', location: '', avatarUrl: '', bio: '', verificationInfo: '' } }
        ]);
    }

    const listings = loadJson(STORAGE_KEYS.LISTINGS, null);
    if (!listings) {
        saveJson(STORAGE_KEYS.LISTINGS, [
            {
                id: 'l_1',
                title: 'Maize (white)',
                category: 'cereals',
                quantity: 50,
                unit: '50kg bag',
                price: 55000,
                currency: 'MWK',
                region: 'Lilongwe',
                phone: '+265 000 000 000',
                notes: 'Dry, clean grain. Pickup available.',
                sellerUserId: 'u_farmer',
                status: 'active',
                createdAt: nowIso()
            },
            {
                id: 'l_2',
                title: 'Beans',
                category: 'legumes',
                quantity: 200,
                unit: 'kg',
                price: 2600,
                currency: 'MWK',
                region: 'Mzuzu',
                phone: '+265 000 000 000',
                notes: 'Red kidney beans.',
                sellerUserId: 'u_farmer',
                status: 'active',
                createdAt: nowIso()
            }
        ]);
    }

    const inquiries = loadJson(STORAGE_KEYS.INQUIRIES, null);
    if (!inquiries) {
        saveJson(STORAGE_KEYS.INQUIRIES, []);
    }

    const prices = loadJson(STORAGE_KEYS.PRICES, null);
    if (!prices) {
        saveJson(STORAGE_KEYS.PRICES, [
            { id: 'p_1', product: 'Maize (white)', market: 'Lilongwe', price: 1100, unit: 'kg', currency: 'MWK', source: 'market survey', updatedAt: nowIso(), updatedBy: 'u_admin' },
            { id: 'p_2', product: 'Rice', market: 'Blantyre', price: 2400, unit: 'kg', currency: 'MWK', source: 'market survey', updatedAt: nowIso(), updatedBy: 'u_admin' },
            { id: 'p_3', product: 'Beans', market: 'Mzuzu', price: 2600, unit: 'kg', currency: 'MWK', source: 'market survey', updatedAt: nowIso(), updatedBy: 'u_admin' }
        ]);
    }

    const loans = loadJson(STORAGE_KEYS.LOANS, null);
    if (!loans) {
        saveJson(STORAGE_KEYS.LOANS, []);
    }

    const insurance = loadJson(STORAGE_KEYS.INSURANCE, null);
    if (!insurance) {
        saveJson(STORAGE_KEYS.INSURANCE, []);
    }

    const chats = loadJson(STORAGE_KEYS.CHATS, null);
    if (!chats) {
        saveJson(STORAGE_KEYS.CHATS, []);
    }
}

function getUsers() {
    return loadJson(STORAGE_KEYS.USERS, []);
}

function saveUsers(users) {
    saveJson(STORAGE_KEYS.USERS, users);
}

function getListings() {
    return loadJson(STORAGE_KEYS.LISTINGS, []);
}

function saveListings(listings) {
    saveJson(STORAGE_KEYS.LISTINGS, listings);
}

function getPrices() {
    return loadJson(STORAGE_KEYS.PRICES, []);
}

function savePrices(prices) {
    saveJson(STORAGE_KEYS.PRICES, prices);
}

function getInquiries() {
    return loadJson(STORAGE_KEYS.INQUIRIES, []);
}

function saveInquiries(inquiries) {
    saveJson(STORAGE_KEYS.INQUIRIES, inquiries);
}

function getLoans() {
    return loadJson(STORAGE_KEYS.LOANS, []);
}

function saveLoans(loans) {
    saveJson(STORAGE_KEYS.LOANS, loans);
}

function getInsurance() {
    return loadJson(STORAGE_KEYS.INSURANCE, []);
}

function saveInsurance(items) {
    saveJson(STORAGE_KEYS.INSURANCE, items);
}

function getChats() {
    return loadJson(STORAGE_KEYS.CHATS, []);
}

function saveChats(chats) {
    saveJson(STORAGE_KEYS.CHATS, chats);
}

function getUserProfile(user) {
    const p = user?.profile || {};
    return {
        businessName: p.businessName || '',
        phone: p.phone || '',
        location: p.location || '',
        avatarUrl: p.avatarUrl || '',
        bio: p.bio || '',
        verificationInfo: p.verificationInfo || ''
    };
}

function byId(id) {
    return document.getElementById(id);
}

function setAuthError(message) {
    const box = byId('authError');
    const text = byId('authErrorText');
    if (!message) {
        box.classList.add('d-none');
        text.textContent = '';
        return;
    }
    text.textContent = message;
    box.classList.remove('d-none');
}

function showLanding() {
    byId('landingPage').classList.remove('d-none');
    byId('authPage').classList.add('d-none');
    byId('navbar').classList.add('d-none');
    byId('app').classList.add('d-none');
    setAuthError(null);
    renderLanding();
}

function openAuth(tab) {
    byId('landingPage').classList.add('d-none');
    byId('authPage').classList.remove('d-none');
    byId('navbar').classList.add('d-none');
    byId('app').classList.add('d-none');
    setAuthError(null);

    const tabId = tab === 'register' ? 'register-tab' : 'login-tab';
    const btn = byId(tabId);
    if (btn) {
        try {
            bootstrap.Tab.getOrCreateInstance(btn).show();
        } catch {
            btn.click();
        }
    }
}

function showPage(isAuthed) {
    byId('landingPage').classList.toggle('d-none', isAuthed);
    byId('authPage').classList.toggle('d-none', true);
    byId('navbar').classList.toggle('d-none', !isAuthed);
    byId('app').classList.toggle('d-none', !isAuthed);
}

function hideAllSections() {
    document.querySelectorAll('#app .section').forEach(el => el.classList.add('d-none'));
}

function showSection(sectionId) {
    hideAllSections();
    byId(sectionId).classList.remove('d-none');
}

function requireAuth() {
    if (!currentUser) {
        hideAllSections();
        showLanding();
        return false;
    }
    return true;
}

function setNavUser() {
    byId('navUserName').textContent = currentUser?.name || '';
    byId('homeUserName').textContent = currentUser?.name || '';
    byId('adminNav').classList.toggle('d-none', !isOwner());
}

function getOwnerEmails() {
    const meta = document.querySelector('meta[name="ulimi-owner-emails"]');
    const raw = String(meta?.getAttribute('content') || '');
    return raw
        .split(',')
        .map(s => String(s).trim().toLowerCase())
        .filter(Boolean);
}

function isOwner() {
    if (!currentUser?.email) return false;
    const owners = getOwnerEmails();
    if (!owners.length) return false;
    return owners.includes(String(currentUser.email).trim().toLowerCase());
}

function persistSession() {
    if (currentUser) {
        localStorage.setItem('ulimi_session', JSON.stringify({ userId: currentUser.id }));
    } else {
        localStorage.removeItem('ulimi_session');
    }

    if (serverSessionToken) {
        localStorage.setItem('ulimi_server_session', serverSessionToken);
    } else {
        localStorage.removeItem('ulimi_server_session');
    }
}

function restoreSession() {
    serverSessionToken = localStorage.getItem('ulimi_server_session');

    const raw = localStorage.getItem('ulimi_session');
    if (!raw) return;
    try {
        const parsed = JSON.parse(raw);
        const users = getUsers();
        const user = users.find(u => u.id === parsed.userId);
        if (user) currentUser = user;
    } catch {
        return;
    }
}

function setOtpUiState(state) {
    const googleBox = byId('googleAuthBox');
    const otpBox = byId('otpBox');
    if (!googleBox || !otpBox) return;

    if (state === 'otp') {
        googleBox.classList.add('d-none');
        otpBox.classList.remove('d-none');
        byId('otpEmail').textContent = otpEmail || '';
        byId('otpCode').value = '';
        byId('otpCode').focus();
        return;
    }

    googleBox.classList.remove('d-none');
    otpBox.classList.add('d-none');
}

async function apiJson(path, options) {
    const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
        ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(data?.message || 'Request failed');
    }
    return data;
}

async function requestOtpFromGoogleCredential(credential) {
    const res = await apiJson('/api/auth/google/request-otp', {
        method: 'POST',
        body: JSON.stringify({ credential })
    });
    return res;
}

async function verifyOtp(email, code) {
    const res = await apiJson('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email, code })
    });
    return res;
}

function upsertUserFromGoogle(googleUser) {
    const users = getUsers();
    const existing = users.find(u => String(u.email).toLowerCase() === String(googleUser.email).toLowerCase());

    if (existing) {
        existing.name = googleUser.name || existing.name;
        existing.profile = existing.profile || { businessName: '', phone: '', location: '', avatarUrl: '', bio: '', verificationInfo: '' };
        if (googleUser.picture && !existing.profile.avatarUrl) {
            existing.profile.avatarUrl = googleUser.picture;
        }
        saveUsers(users);
        return existing;
    }

    const newUser = {
        id: uid('u'),
        name: googleUser.name || 'Ulimi User',
        email: googleUser.email,
        password: '',
        role: 'buyer',
        createdAt: nowIso(),
        profile: {
            businessName: googleUser.name || '',
            phone: '',
            location: '',
            avatarUrl: googleUser.picture || '',
            bio: '',
            verificationInfo: ''
        }
    };
    users.push(newUser);
    saveUsers(users);
    return newUser;
}

function handleGoogleCredentialResponse(response) {
    const credential = response?.credential;
    if (!credential) return;
    lastGoogleCredential = credential;
    setAuthError(null);

    requestOtpFromGoogleCredential(credential)
        .then(r => {
            otpEmail = r.email;
            setOtpUiState('otp');
        })
        .catch(err => {
            setAuthError(err?.message || 'Failed to send verification code');
        });
}

function initGoogleSignIn() {
    const btn = byId('googleBtn');
    if (!btn) return;

    const meta = document.querySelector('meta[name="ulimi-google-client-id"]');
    const clientId = String(meta?.getAttribute('content') || '').trim();
    if (!clientId) {
        setAuthError('Missing Google Client ID. Set <meta name="ulimi-google-client-id" content="..."> in index.html');
        return;
    }

    const tryInit = () => {
        if (!window.google || !google.accounts || !google.accounts.id) return false;

        google.accounts.id.initialize({
            client_id: clientId,
            callback: handleGoogleCredentialResponse
        });
        google.accounts.id.renderButton(btn, {
            theme: 'outline',
            size: 'large',
            width: 360
        });
        return true;
    };

    if (tryInit()) return;

    let attempts = 0;
    const t = setInterval(() => {
        attempts += 1;
        if (tryInit()) {
            clearInterval(t);
            return;
        }
        if (attempts >= 40) {
            clearInterval(t);
            setAuthError('Google Sign-In failed to load. Please refresh.');
        }
    }, 250);
}

function resetOtpFlow() {
    otpEmail = null;
    lastGoogleCredential = null;
    setOtpUiState('google');
    setAuthError(null);
}

function resendOtp() {
    if (!lastGoogleCredential) {
        setAuthError('Please continue with Google again.');
        resetOtpFlow();
        return;
    }
    setAuthError(null);
    requestOtpFromGoogleCredential(lastGoogleCredential)
        .then(r => {
            otpEmail = r.email;
            setOtpUiState('otp');
        })
        .catch(err => {
            setAuthError(err?.message || 'Failed to resend code');
        });
}

function login(email, password) {
    const users = getUsers();
    const user = users.find(u => String(u.email).toLowerCase() === String(email).toLowerCase() && u.password === password);
    if (!user) return { ok: false, message: 'Invalid email or password.' };
    currentUser = user;
    persistSession();
    return { ok: true };
}

function registerUser(name, email, role, password) {
    const users = getUsers();
    const exists = users.some(u => String(u.email).toLowerCase() === String(email).toLowerCase());
    if (exists) return { ok: false, message: 'Email already registered. Please login.' };
    const newUser = {
        id: uid('u'),
        name: String(name).trim(),
        email: String(email).trim(),
        password,
        role,
        createdAt: nowIso(),
        profile: { businessName: '', phone: '', location: '', avatarUrl: '', bio: '', verificationInfo: '' }
    };
    users.push(newUser);
    saveUsers(users);
    currentUser = newUser;
    persistSession();
    return { ok: true };
}

function logout() {
    currentUser = null;
    serverSessionToken = null;
    persistSession();
    showLanding();
    setAuthError(null);
    document.getElementById('loginForm')?.reset();
}

function renderLanding() {
    const listings = getListings().filter(l => l.status === 'active').slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const prices = getPrices().slice().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const users = getUsers();

    const topListings = listings.slice(0, 4);
    const landingListings = byId('landingListings');
    if (landingListings) {
        if (topListings.length === 0) {
            landingListings.innerHTML = `<div class="text-muted">No listings yet.</div>`;
        } else {
            landingListings.innerHTML = topListings.map(l => {
                const seller = users.find(u => u.id === l.sellerUserId);
                return `
                    <div class="border rounded-3 p-3 mb-2">
                        <div class="d-flex justify-content-between align-items-start gap-2">
                            <div>
                                <div class="fw-semibold">${escapeHtml(l.title)}</div>
                                <div class="small text-muted text-capitalize">${escapeHtml(l.category)} • ${escapeHtml(l.region)} • Seller: ${escapeHtml(seller?.name || 'Seller')}</div>
                            </div>
                            <span class="badge text-bg-success">${escapeHtml(formatMoney(l.price, l.currency))} / ${escapeHtml(l.unit)}</span>
                        </div>
                        ${l.notes ? `<div class="small text-muted mt-2">${escapeHtml(l.notes)}</div>` : ''}
                    </div>
                `;
            }).join('');
        }
    }

    const topPrices = prices.slice(0, 6);
    const landingPrices = byId('landingPrices');
    if (landingPrices) {
        if (topPrices.length === 0) {
            landingPrices.innerHTML = `<div class="text-muted">No prices yet.</div>`;
        } else {
            landingPrices.innerHTML = `
                <div class="table-responsive">
                    <table class="table table-hover align-middle mb-0">
                        <thead class="table-light">
                            <tr>
                                <th>Product</th>
                                <th>Market</th>
                                <th class="text-end">Price</th>
                                <th>Unit</th>
                                <th>Currency</th>
                                <th>Updated</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${topPrices.map(p => `
                                <tr>
                                    <td class="fw-semibold">${escapeHtml(p.product)}</td>
                                    <td>${escapeHtml(p.market)}</td>
                                    <td class="text-end fw-semibold">${escapeHtml(Number(p.price).toLocaleString(undefined, { maximumFractionDigits: 2 }))}</td>
                                    <td>${escapeHtml(p.unit)}</td>
                                    <td>${escapeHtml(p.currency)}</td>
                                    <td>${escapeHtml(formatDate(p.updatedAt))}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;
        }
    }
}

function updateHomeStats() {
    const listings = getListings().filter(l => l.status === 'active');
    const prices = getPrices();
    const loans = getLoans().filter(r => r.userId === currentUser.id);
    const insurance = getInsurance().filter(r => r.userId === currentUser.id);

    byId('statListings').textContent = String(listings.length);
    byId('statPrices').textContent = String(prices.length);
    byId('statRequests').textContent = String(loans.length + insurance.length);
}

function showHome() {
    if (!requireAuth()) return;
    setNavUser();
    updateHomeStats();
    showSection('homeSection');
}

function showProfile() {
    if (!requireAuth()) return;
    setNavUser();
    byId('profileName').textContent = currentUser.name;
    byId('profileEmail').textContent = currentUser.email;
    byId('profileRole').textContent = currentUser.role;
    byId('profileSince').textContent = formatDate(currentUser.createdAt);

    const p = getUserProfile(currentUser);
    byId('pfBusiness').value = p.businessName;
    byId('pfPhone').value = p.phone;
    byId('pfLocation').value = p.location;
    byId('pfAvatar').value = p.avatarUrl;
    byId('pfBio').value = p.bio;
    byId('pfVerification').value = p.verificationInfo;

    showSection('profileSection');
}

function resetMarketplaceFilters() {
    byId('mpSearch').value = '';
    byId('mpCategory').value = '';
    byId('mpRegion').value = '';
    renderMarketplace();
}

function renderMarketplace() {
    if (!requireAuth()) return;
    const q = String(byId('mpSearch').value || '').trim().toLowerCase();
    const cat = String(byId('mpCategory').value || '').trim();
    const region = String(byId('mpRegion').value || '').trim().toLowerCase();

    const users = getUsers();
    const listings = getListings().filter(l => l.status === 'active');

    const filtered = listings.filter(l => {
        const hitsQ = !q || String(l.title).toLowerCase().includes(q) || String(l.notes || '').toLowerCase().includes(q);
        const hitsCat = !cat || l.category === cat;
        const hitsRegion = !region || String(l.region || '').toLowerCase().includes(region);
        return hitsQ && hitsCat && hitsRegion;
    });

    byId('mpCount').textContent = `${filtered.length} listing(s)`;

    const container = byId('marketplaceList');
    container.innerHTML = '';

    byId('marketplaceEmpty').classList.toggle('d-none', filtered.length !== 0);

    filtered
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .forEach(l => {
            const seller = users.find(u => u.id === l.sellerUserId);
            const sellerName = seller ? seller.name : 'Unknown';
            const sellerProfile = getUserProfile(seller);
            const sellerLineParts = [sellerProfile.businessName || sellerName, sellerProfile.location].filter(Boolean);
            const sellerLine = sellerLineParts.join(' • ');
            const verified = sellerProfile.verificationInfo ? `<span class="badge text-bg-light border"><i class="fa-solid fa-circle-check me-1"></i>Verified info</span>` : '';
            const card = document.createElement('div');
            card.className = 'col-md-6';

            const priceLabel = `${formatMoney(l.price, l.currency)} / ${l.unit}`;

            card.innerHTML = `
                <div class="listing-card">
                    <div class="d-flex justify-content-between align-items-start gap-2">
                        <div>
                            <div class="fw-bold fs-6">${escapeHtml(l.title)}</div>
                            <div class="small text-muted text-capitalize">${escapeHtml(l.category)} • ${escapeHtml(l.region)}</div>
                        </div>
                        <span class="badge text-bg-success">${escapeHtml(priceLabel)}</span>
                    </div>

                    <div class="mt-3">
                        <div class="kv">
                            <div class="k">Quantity</div>
                            <div class="v">${escapeHtml(String(l.quantity))} ${escapeHtml(l.unit)}</div>
                        </div>
                        <div class="kv mt-1">
                            <div class="k">Seller</div>
                            <div class="v">${escapeHtml(sellerLine || sellerName)}</div>
                        </div>
                        <div class="kv mt-1">
                            <div class="k">Posted</div>
                            <div class="v">${escapeHtml(formatDate(l.createdAt))}</div>
                        </div>
                        ${verified ? `<div class="mt-2">${verified}</div>` : ''}
                        ${l.notes ? `<div class="small-muted mt-2">${escapeHtml(l.notes)}</div>` : ''}
                    </div>

                    <div class="d-flex gap-2 flex-wrap mt-3">
                        <button class="btn btn-sm btn-outline-success" onclick="openInquiry('${escapeAttr(l.id)}')"><i class="fa-solid fa-envelope me-2"></i>Inquire</button>
                        <button class="btn btn-sm btn-outline-primary" onclick="startChatFromListing('${escapeAttr(l.id)}')"><i class="fa-solid fa-comments me-2"></i>Chat</button>
                        <a class="btn btn-sm btn-outline-secondary" href="tel:${encodeURIComponent(l.phone)}"><i class="fa-solid fa-phone me-2"></i>Call</a>
                        ${isOwner() ? `<button class="btn btn-sm btn-outline-danger" onclick="adminArchiveListing('${escapeAttr(l.id)}')"><i class="fa-solid fa-box-archive me-2"></i>Archive</button>` : ''}
                        ${currentUser.id === l.sellerUserId ? `<button class="btn btn-sm btn-outline-danger" onclick="archiveMyListing('${escapeAttr(l.id)}')"><i class="fa-solid fa-trash me-2"></i>Remove</button>` : ''}
                    </div>
                </div>
            `;
            container.appendChild(card);
        });

    renderMyInquiries();
}

function showMarketplace() {
    if (!requireAuth()) return;
    setNavUser();
    byId('newListingCard').classList.toggle('d-none', currentUser.role !== 'farmer' && currentUser.role !== 'admin');
    renderMarketplace();
    showSection('marketplaceSection');
}

function openInquiry(listingId) {
    const listing = getListings().find(l => l.id === listingId);
    if (!listing) return;

    byId('inqListingId').value = listing.id;
    byId('inqListingTitle').textContent = listing.title;
    byId('inqEmail').value = currentUser.email;

    const modalEl = byId('inquiryModal');
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
}

function renderMyInquiries() {
    const inquiries = getInquiries();
    const listings = getListings();

    const my = inquiries
        .filter(i => i.fromUserId === currentUser.id || i.toUserId === currentUser.id)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    const box = byId('myInquiries');

    if (my.length === 0) {
        box.innerHTML = `<div class="text-muted small">No inquiries yet.</div>`;
        return;
    }

    const users = getUsers();

    box.innerHTML = my.map(i => {
        const listing = listings.find(l => l.id === i.listingId);
        const from = users.find(u => u.id === i.fromUserId);
        const to = users.find(u => u.id === i.toUserId);
        const direction = i.fromUserId === currentUser.id ? 'Sent' : 'Received';
        const badgeClass = direction === 'Sent' ? 'badge-soft' : 'text-bg-success';
        return `
            <div class="border rounded-3 p-3 mb-2">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <div>
                        <div class="fw-semibold">${escapeHtml(listing?.title || 'Listing')}</div>
                        <div class="text-muted small">${escapeHtml(direction)} • ${escapeHtml(formatDate(i.createdAt))}</div>
                    </div>
                    <span class="badge ${badgeClass}">${escapeHtml(direction)}</span>
                </div>
                <div class="mt-2 small">${escapeHtml(i.message)}</div>
                <div class="mt-2 small text-muted">From: ${escapeHtml(from?.name || 'Unknown')} • To: ${escapeHtml(to?.name || 'Unknown')}</div>
                <div class="mt-2 d-flex gap-2 flex-wrap">
                    <span class="badge text-bg-light border"><i class="fa-solid fa-phone me-1"></i>${escapeHtml(i.phone)}</span>
                    <span class="badge text-bg-light border"><i class="fa-solid fa-envelope me-1"></i>${escapeHtml(i.email)}</span>
                </div>
            </div>
        `;
    }).join('');
}

function archiveMyListing(listingId) {
    const listings = getListings();
    const l = listings.find(x => x.id === listingId);
    if (!l) return;
    if (l.sellerUserId !== currentUser.id && currentUser.role !== 'admin') return;
    l.status = 'archived';
    l.archivedAt = nowIso();
    saveListings(listings);
    renderMarketplace();
    updateHomeStats();
}

function adminArchiveListing(listingId) {
    if (!isOwner()) return;
    archiveMyListing(listingId);
}

function renderPrices() {
    if (!requireAuth()) return;
    const q = String(byId('priceSearch').value || '').trim().toLowerCase();
    const m = String(byId('priceMarket').value || '').trim().toLowerCase();

    const prices = getPrices();

    const filtered = prices.filter(p => {
        const hitsQ = !q || String(p.product).toLowerCase().includes(q);
        const hitsM = !m || String(p.market).toLowerCase().includes(m);
        return hitsQ && hitsM;
    }).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

    const lastUpdated = prices.length ? prices.reduce((acc, p) => acc > p.updatedAt ? acc : p.updatedAt, prices[0].updatedAt) : null;
    byId('pricesMeta').textContent = lastUpdated ? `Last updated: ${formatDate(lastUpdated)}` : 'No prices yet.';
    byId('pricesCount').textContent = `${filtered.length} record(s)`;

    const table = `
        <div class="table-responsive">
            <table class="table table-hover align-middle">
                <thead class="table-light">
                    <tr>
                        <th>Product</th>
                        <th>Market</th>
                        <th class="text-end">Price</th>
                        <th>Unit</th>
                        <th>Currency</th>
                        <th>Updated</th>
                        <th>Source</th>
                        ${isOwner() ? '<th class="text-end">Actions</th>' : ''}
                    </tr>
                </thead>
                <tbody>
                    ${filtered.map(p => `
                        <tr>
                            <td class="fw-semibold">${escapeHtml(p.product)}</td>
                            <td>${escapeHtml(p.market)}</td>
                            <td class="text-end fw-semibold">${escapeHtml(Number(p.price).toLocaleString(undefined, { maximumFractionDigits: 2 }))}</td>
                            <td>${escapeHtml(p.unit)}</td>
                            <td>${escapeHtml(p.currency)}</td>
                            <td>${escapeHtml(formatDate(p.updatedAt))}</td>
                            <td>${escapeHtml(p.source || '')}</td>
                            ${isOwner() ? `<td class="text-end">
                                <button class="btn btn-sm btn-outline-success" onclick="adminPrefillPrice('${escapeAttr(p.id)}')"><i class="fa-solid fa-pen-to-square"></i></button>
                                <button class="btn btn-sm btn-outline-danger" onclick="adminDeletePrice('${escapeAttr(p.id)}')"><i class="fa-solid fa-trash"></i></button>
                            </td>` : ''}
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;

    byId('pricesTable').innerHTML = filtered.length ? table : `<div class="text-muted">No prices match your search.</div>`;
}

function showPrices() {
    if (!requireAuth()) return;
    setNavUser();
    byId('adminPriceEditor').classList.toggle('d-none', !isOwner());
    renderPrices();
    showSection('pricesSection');
}

function adminPrefillPrice(priceId) {
    if (!isOwner()) return;
    const p = getPrices().find(x => x.id === priceId);
    if (!p) return;
    byId('priceProduct').value = p.product;
    byId('priceValue').value = p.price;
    byId('priceUnit').value = p.unit;
    byId('priceCurrency').value = p.currency;
    byId('priceMarketName').value = p.market;
    byId('priceSource').value = p.source || '';
    showPrices();
}

function adminDeletePrice(priceId) {
    if (!isOwner()) return;
    const prices = getPrices().filter(p => p.id !== priceId);
    savePrices(prices);
    renderPrices();
    updateHomeStats();
}

function showFinance() {
    if (!requireAuth()) return;
    setNavUser();
    renderMyLoans();
    showSection('financeSection');
}

function showInsurance() {
    if (!requireAuth()) return;
    setNavUser();
    renderMyInsurance();
    showSection('insuranceSection');
}

function statusBadge(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'approved') return '<span class="badge text-bg-success">Approved</span>';
    if (s === 'rejected') return '<span class="badge text-bg-danger">Rejected</span>';
    if (s === 'in_review') return '<span class="badge text-bg-warning">In review</span>';
    return '<span class="badge text-bg-secondary">Submitted</span>';
}

function renderMyLoans() {
    const items = getLoans().filter(r => r.userId === currentUser.id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const box = byId('myLoans');
    if (items.length === 0) {
        box.innerHTML = `<div class="text-muted">No loan requests yet.</div>`;
        return;
    }
    box.innerHTML = items.map(r => `
        <div class="border rounded-3 p-3 mb-2">
            <div class="d-flex justify-content-between align-items-start gap-2">
                <div>
                    <div class="fw-semibold">${escapeHtml(r.purpose)}</div>
                    <div class="text-muted small">${escapeHtml(formatDate(r.createdAt))}</div>
                </div>
                ${statusBadge(r.status)}
            </div>
            <div class="mt-2 small">Amount: <span class="fw-semibold">${escapeHtml(formatMoney(r.amount, r.currency))}</span> • Term: <span class="fw-semibold">${escapeHtml(String(r.termMonths))} months</span></div>
            ${r.adminNote ? `<div class="mt-2 small text-muted">Admin note: ${escapeHtml(r.adminNote)}</div>` : ''}
        </div>
    `).join('');
}

function renderMyInsurance() {
    const items = getInsurance().filter(r => r.userId === currentUser.id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const box = byId('myInsurance');
    if (items.length === 0) {
        box.innerHTML = `<div class="text-muted">No insurance requests yet.</div>`;
        return;
    }
    box.innerHTML = items.map(r => `
        <div class="border rounded-3 p-3 mb-2">
            <div class="d-flex justify-content-between align-items-start gap-2">
                <div>
                    <div class="fw-semibold">${escapeHtml(r.crop)}</div>
                    <div class="text-muted small">${escapeHtml(formatDate(r.createdAt))}</div>
                </div>
                ${statusBadge(r.status)}
            </div>
            <div class="mt-2 small">Area: <span class="fw-semibold">${escapeHtml(String(r.area))} ${escapeHtml(r.areaUnit)}</span> • Location: <span class="fw-semibold">${escapeHtml(r.region)}</span></div>
            ${r.adminNote ? `<div class="mt-2 small text-muted">Admin note: ${escapeHtml(r.adminNote)}</div>` : ''}
        </div>
    `).join('');
}

function showAdmin() {
    if (!requireAuth()) return;
    if (!isOwner()) {
        showHome();
        return;
    }
    setNavUser();
    renderAdmin();
    showSection('adminSection');
}

function renderAdmin() {
    const listings = getListings();
    const loans = getLoans();
    const insurance = getInsurance();

    const activeListings = listings.filter(l => l.status === 'active');
    const pendingLoans = loans.filter(r => r.status === 'submitted' || r.status === 'in_review');
    const pendingInsurance = insurance.filter(r => r.status === 'submitted' || r.status === 'in_review');

    byId('adminStats').innerHTML = `
        <div class="col-md-4">
            <div class="card"><div class="card-body">
                <div class="d-flex align-items-center gap-3">
                    <div class="stat-icon bg-success-subtle text-success"><i class="fa-solid fa-store"></i></div>
                    <div>
                        <div class="text-muted small">Active listings</div>
                        <div class="fs-4 fw-bold">${activeListings.length}</div>
                    </div>
                </div>
            </div></div>
        </div>
        <div class="col-md-4">
            <div class="card"><div class="card-body">
                <div class="d-flex align-items-center gap-3">
                    <div class="stat-icon bg-warning-subtle text-warning"><i class="fa-solid fa-hand-holding-dollar"></i></div>
                    <div>
                        <div class="text-muted small">Loan requests pending</div>
                        <div class="fs-4 fw-bold">${pendingLoans.length}</div>
                    </div>
                </div>
            </div></div>
        </div>
        <div class="col-md-4">
            <div class="card"><div class="card-body">
                <div class="d-flex align-items-center gap-3">
                    <div class="stat-icon bg-primary-subtle text-primary"><i class="fa-solid fa-shield-halved"></i></div>
                    <div>
                        <div class="text-muted small">Insurance requests pending</div>
                        <div class="fs-4 fw-bold">${pendingInsurance.length}</div>
                    </div>
                </div>
            </div></div>
        </div>
    `;

    byId('adminLoans').innerHTML = renderAdminLoanList(loans);
    byId('adminInsurance').innerHTML = renderAdminInsuranceList(insurance);
    byId('adminListings').innerHTML = renderAdminListingList(listings);
}

function renderAdminLoanList(loans) {
    if (loans.length === 0) return `<div class="text-muted">No loan requests.</div>`;
    const users = getUsers();
    const rows = loans
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(r => {
            const u = users.find(x => x.id === r.userId);
            return `
                <div class="border rounded-3 p-3 mb-2">
                    <div class="d-flex justify-content-between align-items-start gap-2">
                        <div>
                            <div class="fw-semibold">${escapeHtml(r.purpose)}</div>
                            <div class="small text-muted">Applicant: ${escapeHtml(u?.name || '')} • ${escapeHtml(formatDate(r.createdAt))}</div>
                        </div>
                        ${statusBadge(r.status)}
                    </div>
                    <div class="mt-2 small">Amount: <span class="fw-semibold">${escapeHtml(formatMoney(r.amount, r.currency))}</span> • Term: <span class="fw-semibold">${escapeHtml(String(r.termMonths))} months</span></div>
                    <div class="mt-2 small text-muted">Phone: ${escapeHtml(r.phone)}</div>
                    ${r.notes ? `<div class="mt-2 small">${escapeHtml(r.notes)}</div>` : ''}
                    <div class="d-flex gap-2 flex-wrap mt-3">
                        <button class="btn btn-sm btn-outline-warning" onclick="adminSetLoanStatus('${escapeAttr(r.id)}','in_review')"><i class="fa-solid fa-hourglass-half me-1"></i>Review</button>
                        <button class="btn btn-sm btn-outline-success" onclick="adminSetLoanStatus('${escapeAttr(r.id)}','approved')"><i class="fa-solid fa-check me-1"></i>Approve</button>
                        <button class="btn btn-sm btn-outline-danger" onclick="adminSetLoanStatus('${escapeAttr(r.id)}','rejected')"><i class="fa-solid fa-xmark me-1"></i>Reject</button>
                        <button class="btn btn-sm btn-outline-secondary" onclick="adminAddLoanNote('${escapeAttr(r.id)}')"><i class="fa-solid fa-note-sticky me-1"></i>Note</button>
                    </div>
                </div>
            `;
        }).join('');
    return rows;
}

function renderAdminInsuranceList(items) {
    if (items.length === 0) return `<div class="text-muted">No insurance requests.</div>`;
    const users = getUsers();
    return items
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(r => {
            const u = users.find(x => x.id === r.userId);
            return `
                <div class="border rounded-3 p-3 mb-2">
                    <div class="d-flex justify-content-between align-items-start gap-2">
                        <div>
                            <div class="fw-semibold">${escapeHtml(r.crop)}</div>
                            <div class="small text-muted">Applicant: ${escapeHtml(u?.name || '')} • ${escapeHtml(formatDate(r.createdAt))}</div>
                        </div>
                        ${statusBadge(r.status)}
                    </div>
                    <div class="mt-2 small">Area: <span class="fw-semibold">${escapeHtml(String(r.area))} ${escapeHtml(r.areaUnit)}</span> • Location: <span class="fw-semibold">${escapeHtml(r.region)}</span></div>
                    <div class="mt-2 small text-muted">Phone: ${escapeHtml(r.phone)}</div>
                    ${r.notes ? `<div class="mt-2 small">${escapeHtml(r.notes)}</div>` : ''}
                    <div class="d-flex gap-2 flex-wrap mt-3">
                        <button class="btn btn-sm btn-outline-warning" onclick="adminSetInsuranceStatus('${escapeAttr(r.id)}','in_review')"><i class="fa-solid fa-hourglass-half me-1"></i>Review</button>
                        <button class="btn btn-sm btn-outline-success" onclick="adminSetInsuranceStatus('${escapeAttr(r.id)}','approved')"><i class="fa-solid fa-check me-1"></i>Approve</button>
                        <button class="btn btn-sm btn-outline-danger" onclick="adminSetInsuranceStatus('${escapeAttr(r.id)}','rejected')"><i class="fa-solid fa-xmark me-1"></i>Reject</button>
                        <button class="btn btn-sm btn-outline-secondary" onclick="adminAddInsuranceNote('${escapeAttr(r.id)}')"><i class="fa-solid fa-note-sticky me-1"></i>Note</button>
                    </div>
                </div>
            `;
        }).join('');
}

function renderAdminListingList(listings) {
    if (listings.length === 0) return `<div class="text-muted">No listings.</div>`;
    const users = getUsers();
    return listings
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(l => {
            const seller = users.find(u => u.id === l.sellerUserId);
            const status = l.status === 'active' ? '<span class="badge text-bg-success">Active</span>' : '<span class="badge text-bg-secondary">Archived</span>';
            return `
                <div class="border rounded-3 p-3 mb-2">
                    <div class="d-flex justify-content-between align-items-start gap-2">
                        <div>
                            <div class="fw-semibold">${escapeHtml(l.title)}</div>
                            <div class="small text-muted text-capitalize">${escapeHtml(l.category)} • ${escapeHtml(l.region)} • Seller: ${escapeHtml(seller?.name || '')}</div>
                        </div>
                        ${status}
                    </div>
                    <div class="mt-2 small">${escapeHtml(formatMoney(l.price, l.currency))} / ${escapeHtml(l.unit)} • Qty: ${escapeHtml(String(l.quantity))}</div>
                    <div class="mt-2 small text-muted">Phone: ${escapeHtml(l.phone)} • Posted: ${escapeHtml(formatDate(l.createdAt))}</div>
                    <div class="d-flex gap-2 flex-wrap mt-3">
                        ${l.status === 'active' ? `<button class="btn btn-sm btn-outline-danger" onclick="adminArchiveListing('${escapeAttr(l.id)}')"><i class="fa-solid fa-box-archive me-1"></i>Archive</button>` : ''}
                    </div>
                </div>
            `;
        }).join('');
}

function adminSetLoanStatus(id, status) {
    if (!isOwner()) return;
    const loans = getLoans();
    const r = loans.find(x => x.id === id);
    if (!r) return;
    r.status = status;
    r.updatedAt = nowIso();
    r.updatedBy = currentUser.id;
    saveLoans(loans);
    renderAdmin();
    renderMyLoans();
    updateHomeStats();
}

function adminAddLoanNote(id) {
    if (!isOwner()) return;
    const note = window.prompt('Admin note (optional):');
    if (note === null) return;
    const loans = getLoans();
    const r = loans.find(x => x.id === id);
    if (!r) return;
    r.adminNote = String(note).trim();
    r.updatedAt = nowIso();
    r.updatedBy = currentUser.id;
    saveLoans(loans);
    renderAdmin();
    renderMyLoans();
}

function adminSetInsuranceStatus(id, status) {
    if (!isOwner()) return;
    const items = getInsurance();
    const r = items.find(x => x.id === id);
    if (!r) return;
    r.status = status;
    r.updatedAt = nowIso();
    r.updatedBy = currentUser.id;
    saveInsurance(items);
    renderAdmin();
    renderMyInsurance();
    updateHomeStats();
}

function adminAddInsuranceNote(id) {
    if (!isOwner()) return;
    const note = window.prompt('Admin note (optional):');
    if (note === null) return;
    const items = getInsurance();
    const r = items.find(x => x.id === id);
    if (!r) return;
    r.adminNote = String(note).trim();
    r.updatedAt = nowIso();
    r.updatedBy = currentUser.id;
    saveInsurance(items);
    renderAdmin();
    renderMyInsurance();
}

function escapeHtml(str) {
    return String(str)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

function escapeAttr(str) {
    return escapeHtml(str).replaceAll('`', '&#096;');
}

function attachHandlers() {
    byId('loginForm').addEventListener('submit', (e) => {
        e.preventDefault();
        setAuthError(null);
        const email = byId('loginEmail').value;
        const password = byId('loginPassword').value;
        const res = login(email, password);
        if (!res.ok) {
            setAuthError(res.message);
            return;
        }
        showPage(true);
        showHome();
    });

    byId('registerForm').addEventListener('submit', (e) => {
        e.preventDefault();
        setAuthError(null);
        const name = byId('regName').value;
        const email = byId('regEmail').value;
        const role = byId('regRole').value;
        const password = byId('regPassword').value;
        const res = registerUser(name, email, role, password);
        if (!res.ok) {
            setAuthError(res.message);
            return;
        }
        showPage(true);
        showHome();
    });

    byId('profileForm').addEventListener('submit', (e) => {
        e.preventDefault();
        if (!currentUser) return;

        const users = getUsers();
        const idx = users.findIndex(u => u.id === currentUser.id);
        if (idx === -1) return;

        users[idx].profile = {
            businessName: String(byId('pfBusiness').value || '').trim(),
            phone: String(byId('pfPhone').value || '').trim(),
            location: String(byId('pfLocation').value || '').trim(),
            avatarUrl: String(byId('pfAvatar').value || '').trim(),
            bio: String(byId('pfBio').value || '').trim(),
            verificationInfo: String(byId('pfVerification').value || '').trim()
        };

        saveUsers(users);
        currentUser = users[idx];
        persistSession();
        showProfile();
        renderMarketplace();
    });

    byId('chatComposeForm').addEventListener('submit', (e) => {
        e.preventDefault();
        if (!currentUser || !currentChatId) return;
        const text = String(byId('chatMessageInput').value || '').trim();
        if (!text) return;

        const chats = getChats();
        const thread = chats.find(t => t.id === currentChatId);
        if (!thread) return;

        const msg = { id: uid('msg'), fromUserId: currentUser.id, text, createdAt: nowIso() };
        thread.messages = Array.isArray(thread.messages) ? thread.messages : [];
        thread.messages.push(msg);
        thread.updatedAt = nowIso();
        saveChats(chats);

        byId('chatMessageInput').value = '';
        renderChatThreads();
        renderChatConversation(currentChatId);
    });

    byId('listingForm').addEventListener('submit', (e) => {
        e.preventDefault();
        if (!currentUser || (currentUser.role !== 'farmer' && currentUser.role !== 'admin')) return;

        const listing = {
            id: uid('l'),
            title: byId('listTitle').value.trim(),
            category: byId('listCategory').value,
            quantity: Number(byId('listQuantity').value),
            unit: byId('listUnit').value,
            price: Number(byId('listPrice').value),
            currency: byId('listCurrency').value,
            region: byId('listRegion').value.trim(),
            phone: byId('listPhone').value.trim(),
            notes: byId('listNotes').value.trim(),
            sellerUserId: currentUser.id,
            status: 'active',
            createdAt: nowIso()
        };

        const listings = getListings();
        listings.unshift(listing);
        saveListings(listings);
        e.target.reset();
        renderMarketplace();
        updateHomeStats();
    });

    byId('inquiryForm').addEventListener('submit', (e) => {
        e.preventDefault();
        if (!currentUser) return;

        const listingId = byId('inqListingId').value;
        const listing = getListings().find(l => l.id === listingId);
        if (!listing) return;

        const inquiry = {
            id: uid('inq'),
            listingId,
            fromUserId: currentUser.id,
            toUserId: listing.sellerUserId,
            message: byId('inqMessage').value.trim(),
            phone: byId('inqPhone').value.trim(),
            email: byId('inqEmail').value.trim(),
            createdAt: nowIso()
        };

        const inquiries = getInquiries();
        inquiries.unshift(inquiry);
        saveInquiries(inquiries);

        const modalEl = byId('inquiryModal');
        bootstrap.Modal.getOrCreateInstance(modalEl).hide();
        e.target.reset();
        renderMyInquiries();
        updateHomeStats();
    });

    byId('priceForm').addEventListener('submit', (e) => {
        e.preventDefault();
        if (!currentUser || !isOwner()) return;

        const product = byId('priceProduct').value.trim();
        const market = byId('priceMarketName').value.trim();
        const unit = byId('priceUnit').value.trim();
        const currency = byId('priceCurrency').value;
        const price = Number(byId('priceValue').value);
        const source = byId('priceSource').value.trim();

        const prices = getPrices();
        const existing = prices.find(p => String(p.product).toLowerCase() === product.toLowerCase() && String(p.market).toLowerCase() === market.toLowerCase() && String(p.unit).toLowerCase() === unit.toLowerCase() && String(p.currency).toLowerCase() === currency.toLowerCase());

        if (existing) {
            existing.price = price;
            existing.source = source;
            existing.updatedAt = nowIso();
            existing.updatedBy = currentUser.id;
        } else {
            prices.unshift({ id: uid('p'), product, market, unit, currency, price, source, updatedAt: nowIso(), updatedBy: currentUser.id });
        }

        savePrices(prices);
        e.target.reset();
        renderPrices();
        updateHomeStats();
    });

    byId('loanForm').addEventListener('submit', (e) => {
        e.preventDefault();
        if (!currentUser) return;

        const req = {
            id: uid('loan'),
            userId: currentUser.id,
            purpose: byId('loanPurpose').value.trim(),
            amount: Number(byId('loanAmount').value),
            currency: byId('loanCurrency').value,
            termMonths: Number(byId('loanTerm').value),
            phone: byId('loanPhone').value.trim(),
            notes: byId('loanNotes').value.trim(),
            status: 'submitted',
            createdAt: nowIso()
        };

        const loans = getLoans();
        loans.unshift(req);
        saveLoans(loans);
        e.target.reset();
        renderMyLoans();
        updateHomeStats();
    });

    byId('insuranceForm').addEventListener('submit', (e) => {
        e.preventDefault();
        if (!currentUser) return;

        const req = {
            id: uid('ins'),
            userId: currentUser.id,
            crop: byId('insCrop').value.trim(),
            area: Number(byId('insArea').value),
            areaUnit: byId('insAreaUnit').value,
            region: byId('insRegion').value.trim(),
            phone: byId('insPhone').value.trim(),
            notes: byId('insNotes').value.trim(),
            status: 'submitted',
            createdAt: nowIso()
        };

        const items = getInsurance();
        items.unshift(req);
        saveInsurance(items);
        e.target.reset();
        renderMyInsurance();
        updateHomeStats();
    });

    byId('otpForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        setAuthError(null);
        const code = String(byId('otpCode').value || '').trim();
        if (!otpEmail) {
            setAuthError('No email found. Please start over.');
            return;
        }
        if (!code || code.length < 6) {
            setAuthError('Enter the 6-digit code.');
            return;
        }
        try {
            const res = await verifyOtp(otpEmail, code);
            serverSessionToken = res.token;
            const u = upsertUserFromGoogle(res.user);
            currentUser = u;
            persistSession();
            showPage(true);
            showHome();
            resetOtpFlow();
        } catch (err) {
            setAuthError(err?.message || 'Verification failed');
        }
    });
}

function init() {
    ensureSeedData();
    restoreSession();
    attachHandlers();
    initGoogleSignIn();
    setOtpUiState('google');

    if (currentUser) {
        showPage(true);
        showHome();
    } else {
        showLanding();
    }
}

window.showHome = showHome;
window.showMarketplace = showMarketplace;
window.showPrices = showPrices;
window.showFinance = showFinance;
window.showInsurance = showInsurance;
window.showAdmin = showAdmin;
window.showProfile = showProfile;
window.showLanding = showLanding;
window.openAuth = openAuth;
window.showChat = showChat;
window.startChatFromListing = startChatFromListing;
window.openChatThread = openChatThread;
window.resetOtpFlow = resetOtpFlow;
window.resendOtp = resendOtp;
window.logout = logout;
window.resetMarketplaceFilters = resetMarketplaceFilters;
window.openInquiry = openInquiry;
window.archiveMyListing = archiveMyListing;
window.adminArchiveListing = adminArchiveListing;
window.adminPrefillPrice = adminPrefillPrice;
window.adminDeletePrice = adminDeletePrice;
window.adminSetLoanStatus = adminSetLoanStatus;
window.adminAddLoanNote = adminAddLoanNote;
window.adminSetInsuranceStatus = adminSetInsuranceStatus;
window.adminAddInsuranceNote = adminAddInsuranceNote;
window.renderMarketplace = renderMarketplace;
window.renderPrices = renderPrices;

init();
