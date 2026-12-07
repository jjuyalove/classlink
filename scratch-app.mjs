
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, collection, addDoc, deleteDoc, doc, onSnapshot } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

/* ---------------- 설정 ---------------- */
const firebaseConfig = {
    apiKey: "AIzaSyCRO9JB7-akyqRzYlZtAKMnpRElfmNE5Yk",
    authDomain: "christmas-wish-6bd1a.firebaseapp.com",
    projectId: "christmas-wish-6bd1a",
    storageBucket: "christmas-wish-6bd1a.firebasestorage.app",
    messagingSenderId: "937185155600",
    appId: "1:937185155600:web:1213eb296d040c0e460895"
};
const COLLECTION = 'class_share_links';
const LOCAL_KEY = 'class_share_local_v1';

/* ---------------- 상태 ---------------- */
let db = null;
let auth = null;
let currentUser = null;
let localMode = false;         // Firestore를 못 쓰는 상태(규칙 게시 전·연결 실패) → 이 기기에만 저장
let localPosts = [];
let currentPosts = [];

const params = new URLSearchParams(window.location.search);
let isTeacher = params.get('t') === '1' || params.get('mode') === 'teacher';
let isPreviewStudent = false;

function isStudentView() {
    return !isTeacher || isPreviewStudent;
}

/* ---------------- 주소 ---------------- */
// 학생용 기본 주소: https://jjuyalove.github.io/class/ (파라미터 없이 가장 짧게)
function studentUrl() {
    let path = window.location.pathname.replace(/index\.html$/i, '');
    if (!path.endsWith('/')) path += '/';
    return window.location.origin + path;
}

function cleanStudentAddressBar() {
    // ?s=1 ?mode=student 등으로 들어와도 주소창을 가장 짧은 기본 주소로 정리
    if (!window.location.search && !window.location.hash) return;
    history.replaceState(null, '', studentUrl());
}

function enterTeacherMode() {
    isTeacher = true;
    isPreviewStudent = false;
    const u = new URL(window.location.href);
    u.search = '?t=1';
    u.hash = '';
    history.replaceState(null, '', u.toString());
    applyViewMode();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function exitTeacherMode() {
    isTeacher = false;
    isPreviewStudent = false;
    history.replaceState(null, '', studentUrl());
    applyViewMode();
    render();
}

/* ---------------- 화면 모드 ---------------- */
function applyViewMode() {
    const student = isStudentView();

    document.getElementById('teacherEntryBtn').classList.toggle('hidden', !student);
    const tc = document.getElementById('teacherControls');
    tc.classList.toggle('hidden', student);
    tc.classList.toggle('flex', !student);
    document.getElementById('studentLinkBanner').classList.toggle('hidden', student);
    document.getElementById('postFormSection').classList.toggle('hidden', student);
    document.getElementById('previewBar').classList.toggle('hidden', !(isTeacher && isPreviewStudent));

    const shareText = document.getElementById('studentShareUrlText');
    if (shareText) shareText.textContent = studentUrl();

    if (isTeacher && isPreviewStudent) {
        // 미리보기 중에도 규칙 안내는 교사가 알아야 하므로 보여 준다(학생 화면에는 숨김)
        updateNotice();
    } else if (student) {
        hideNotice();
    } else {
        updateNotice();
    }
}

/* ---------------- 안내 배너 ---------------- */
let noticeState = null; // null | 'rules' | 'offline'

function updateNotice() {
    const el = document.getElementById('noticeBanner');
    if (!isTeacher) { hideNotice(); return; }
    if (!noticeState) { el.classList.add('hidden'); return; }
    const title = document.getElementById('noticeTitle');
    const body = document.getElementById('noticeBody');
    if (noticeState === 'rules') {
        title.textContent = 'Firestore 규칙 게시 후 실시간 공유가 활성화됩니다';
        body.textContent = '지금 올린 링크는 이 기기에만 저장되어 미리보기로 보입니다. 규칙을 게시하면 학생 화면에도 바로 나타납니다.';
    } else {
        title.textContent = '클라우드에 연결하지 못했습니다';
        body.textContent = '네트워크나 로그인 상태를 확인해 주세요. 지금 올린 링크는 이 기기에만 저장됩니다.';
    }
    el.classList.remove('hidden');
}

function hideNotice() {
    document.getElementById('noticeBanner').classList.add('hidden');
}

function setConnBadge(on) {
    const b = document.getElementById('connBadge');
    b.classList.toggle('hidden', !on);
}

/* ---------------- 로컬 저장(미리보기) ---------------- */
function loadLocal() {
    try {
        const raw = localStorage.getItem(LOCAL_KEY);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr.filter(p => p && p.title && p.url) : [];
    } catch (e) { return []; }
}

function saveLocal() {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(localPosts)); } catch (e) {}
}

function sortPosts(list) {
    return [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function enableLocalMode(reason) {
    localMode = true;
    localPosts = loadLocal();
    currentPosts = sortPosts(localPosts);
    setConnBadge(false);
    noticeState = reason;
    updateNotice();
    render();
}

/* ---------------- 클라우드 ---------------- */
async function initCloud() {
    try {
        const app = initializeApp(firebaseConfig);
        auth = getAuth(app);
        db = getFirestore(app);

        onAuthStateChanged(auth, (user) => {
            if (user && !currentUser) {
                currentUser = user;
                subscribe();
            }
            currentUser = user;
        });

        await signInAnonymously(auth);
    } catch (error) {
        console.warn('Firebase 초기화 실패:', error);
        enableLocalMode('offline');
    }
}

function subscribe() {
    if (!db || !currentUser) return;
    onSnapshot(collection(db, COLLECTION), (snapshot) => {
        const list = [];
        snapshot.forEach((d) => list.push({ id: d.id, ...d.data() }));
        currentPosts = sortPosts(list);
        localMode = false;
        noticeState = null;
        setConnBadge(true);
        updateNotice();
        render();
    }, (error) => {
        console.warn('실시간 구독 실패:', error);
        enableLocalMode(error && error.code === 'permission-denied' ? 'rules' : 'offline');
    });
}

/* ---------------- 렌더 ---------------- */
function escapeHtml(str) {
    if (str === undefined || str === null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function shortUrlText(rawUrl) {
    try {
        const p = new URL(rawUrl);
        let t = p.hostname.replace(/^www\./i, '') + (p.pathname === '/' ? '' : p.pathname);
        if (p.search) t += p.search;
        if (t.length > 46) t = t.slice(0, 43) + '...';
        return t;
    } catch (e) {
        return String(rawUrl || '').replace(/^https?:\/\/(www\.)?/i, '');
    }
}

function render() {
    const container = document.getElementById('postsContainer');
    if (!container) return;

    const student = isStudentView();
    const posts = currentPosts || [];

    if (posts.length === 0) {
        container.innerHTML = `
            <div class="bg-white rounded-3xl border border-dashed border-slate-300 p-9 sm:p-12 text-center">
                <p class="text-slate-500 font-bold text-sm sm:text-base">아직 올라온 링크가 없습니다</p>
                <p class="text-slate-400 text-xs sm:text-sm mt-1.5">${student
                    ? '선생님이 링크를 올리면 여기에 버튼이 나타납니다.'
                    : '위 입력창에 버튼 이름과 링크 주소를 넣고 올리기를 눌러 보세요.'}</p>
            </div>`;
        return;
    }

    container.innerHTML = posts.map((post) => {
        const id = escapeHtml(post.id);
        const title = escapeHtml(post.title || '수업 링크');
        const url = escapeHtml(post.url);
        const shortText = escapeHtml(shortUrlText(post.url));
        const teacherTools = student ? '' : `
                <div class="flex gap-2">
                    <button type="button" data-action="copy" data-url="${url}"
                            class="flex-1 bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-600 text-xs font-bold py-2.5 rounded-xl transition-colors">
                        <span class="copy-label">주소 복사</span>
                    </button>
                    <button type="button" data-action="delete" data-id="${id}"
                            class="bg-rose-50 hover:bg-rose-100 active:bg-rose-200 text-rose-600 text-xs font-bold py-2.5 px-4 rounded-xl transition-colors border border-rose-200/70">
                        삭제
                    </button>
                </div>`;

        return `
            <section class="bg-white rounded-3xl shadow-lg shadow-slate-200/60 border border-slate-100 p-4 sm:p-5">
                <a href="${url}" target="_blank" rel="noopener noreferrer"
                   class="link-btn block w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-5 py-5 sm:py-6 rounded-2xl shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2.5 text-base sm:text-lg text-center break-words">
                    <svg class="w-5 h-5 sm:w-6 sm:h-6 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/>
                    </svg>
                    <span>${title}</span>
                </a>
                <div class="mt-2.5 flex items-center justify-between gap-3 px-1">
                    <a href="${url}" target="_blank" rel="noopener noreferrer" title="${url}"
                       class="min-w-0 truncate font-mono text-[11px] sm:text-xs text-slate-400 hover:text-indigo-600 hover:underline">${shortText}</a>
                </div>
                ${teacherTools ? `<div class="mt-3">${teacherTools}</div>` : ''}
            </section>`;
    }).join('');
}

/* ---------------- 만들기 / 삭제 ---------------- */
function defaultTitle(url) {
    try {
        const p = new URL(url);
        const host = p.hostname.replace(/^www\./i, '');
        if (/makecode/i.test(host)) return 'MakeCode 바로가기';
        return host + ' 바로가기';
    } catch (e) {
        return '수업 링크 바로가기';
    }
}

window.handleCreate = async function (event) {
    event.preventDefault();
    if (isStudentView()) return;

    const titleInput = document.getElementById('inputTitle');
    const urlInput = document.getElementById('inputUrl');
    const submitBtn = document.getElementById('submitBtn');

    let url = urlInput.value.trim();
    let title = titleInput.value.trim();
    if (!url) return;

    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    try { new URL(url); } catch (e) { showToast('주소 형식을 확인해 주세요.'); return; }
    if (!title) title = defaultTitle(url);
    title = title.slice(0, 40);

    if (!localMode && !currentUser) {
        showToast('연결 준비 중입니다. 잠시 뒤 다시 눌러 주세요.');
        return;
    }

    const post = { title, url, createdAt: Date.now(), authorId: currentUser ? currentUser.uid : 'local' };

    submitBtn.disabled = true;
    submitBtn.textContent = '올리는 중';

    try {
        if (localMode || !db || !currentUser) throw new Error('local');
        await addDoc(collection(db, COLLECTION), post);
        titleInput.value = '';
        urlInput.value = '';
        titleInput.focus();
        showToast('링크를 올렸습니다. 학생 화면에 바로 나타납니다.');
    } catch (error) {
        if (error && error.code === 'permission-denied') {
            noticeState = 'rules';
        } else if (!localMode) {
            noticeState = 'offline';
        }
        localMode = true;
        localPosts = loadLocal();
        localPosts.push({ ...post, id: 'local-' + post.createdAt });
        saveLocal();
        currentPosts = sortPosts(localPosts);
        updateNotice();
        render();
        titleInput.value = '';
        urlInput.value = '';
        titleInput.focus();
        showToast(noticeState === 'rules'
            ? '규칙 게시 전이라 이 기기에만 저장했습니다.'
            : '이 기기에만 저장했습니다.');
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = '올리기';
    }
};

window.deletePost = async function (postId) {
    if (isStudentView()) return;
    if (!postId) return;

    if (localMode || String(postId).startsWith('local-') || !db || !currentUser) {
        localPosts = loadLocal().filter((p) => p.id !== postId);
        saveLocal();
        currentPosts = sortPosts(localPosts);
        render();
        showToast('링크를 삭제했습니다.');
        return;
    }

    try {
        await deleteDoc(doc(db, COLLECTION, postId));
        showToast('링크를 삭제했습니다.');
    } catch (error) {
        console.warn('삭제 실패:', error);
        showToast('삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }
};

/* ---------------- 도구 ---------------- */
window.togglePreview = function () {
    if (!isTeacher) return;
    isPreviewStudent = !isPreviewStudent;
    applyViewMode();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(isPreviewStudent ? '학생 화면과 똑같이 보입니다.' : '교사용 화면으로 돌아왔습니다.');
};

window.copyStudentLink = function () {
    copyText(studentUrl(), '학생용 링크를 복사했습니다. 학생에게 붙여넣어 주세요.');
};

function copyText(text, okMessage) {
    const done = () => showToast(okMessage);
    if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
        fallbackCopy(text, done);
    }
}

function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    if (ok) done(); else showToast('복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요.');
}

window.openQrModal = function () {
    const modal = document.getElementById('qrModal');
    const box = document.getElementById('qrCodeContainer');
    const url = studentUrl();
    document.getElementById('qrUrlDisplay').textContent = url;

    box.innerHTML = '';
    if (typeof QRCode !== 'undefined') {
        new QRCode(box, {
            text: url,
            width: 208,
            height: 208,
            colorDark: '#0f172a',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
        });
    } else {
        box.innerHTML = '<p class="text-xs text-slate-400 p-6">QR을 불러오지 못했습니다.</p>';
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

window.closeQrModal = function () {
    const modal = document.getElementById('qrModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

window.enterTeacherMode = enterTeacherMode;
window.exitTeacherMode = exitTeacherMode;

/* 토스트 */
let toastTimer;
window.showToast = function (message) {
    const toast = document.getElementById('toastMessage');
    document.getElementById('toastText').textContent = message;
    toast.classList.remove('opacity-0', 'translate-y-2');
    toast.classList.add('opacity-100', 'translate-y-0');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toast.classList.remove('opacity-100', 'translate-y-0');
        toast.classList.add('opacity-0', 'translate-y-2');
    }, 2800);
};

/* 이벤트 위임: 목록의 복사·삭제 버튼 */
document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'delete') {
        deletePost(btn.dataset.id);
    } else if (action === 'copy') {
        copyText(btn.dataset.url, '링크 주소를 복사했습니다.');
        const label = btn.querySelector('.copy-label');
        if (label) {
            label.textContent = '복사 완료';
            setTimeout(() => { label.textContent = '주소 복사'; }, 1600);
        }
    }
});

/* 모달 바깥 누르기 / ESC */
document.getElementById('qrModal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeQrModal();
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeQrModal();
});

/* 시작 */
applyViewMode();
render();
if (isTeacher) updateNotice();
else cleanStudentAddressBar();
initCloud();
