import { initializeApp } from "https://www.gstatic.com/firebasejs/10.10.0/firebase-app.js";
import { getFirestore, collection, addDoc, onSnapshot, query, orderBy, doc, updateDoc, deleteDoc, getDoc, setDoc, arrayUnion, writeBatch, where } from "https://www.gstatic.com/firebasejs/10.10.0/firebase-firestore.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.10.0/firebase-auth.js";

const firebaseConfig = {
    apiKey: "AIzaSyBFcSpD8iPRuunqFZ7SI1bnumPkfn5iBW0",
    authDomain: "gastos-duo.firebaseapp.com",
    projectId: "gastos-duo",
    storageBucket: "gastos-duo.firebasestorage.app",
    messagingSenderId: "834478110242",
    appId: "1:834478110242:web:41913d4332dd5be63efc7b"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

// ESTADO GLOBAL
window.usuarioLogueado = null;
window.espacioActual = null;
window.configuracionGlobal = { categorias: { gasto: {}, ingreso: {} }, tiendas: [], cuentas: [] };
window.movimientosActuales = {};

// --- SEGURIDAD Y AUTH ---
onAuthStateChanged(auth, async (user) => {
    if (user) {
        window.usuarioLogueado = user;
        const userRef = doc(db, "usuarios", user.uid);
        const userDoc = await getDoc(userRef);
        
        if (userDoc.exists() && userDoc.data().espacioId) {
            iniciarAppPrincipal(userDoc.data().espacioId, user);
        } else {
            document.getElementById('pantalla-login').style.display = 'none';
            document.getElementById('nombre-usuario-auth').innerText = user.displayName.split(" ")[0];
            document.getElementById('pantalla-vinculacion').style.display = 'flex';
        }
    } else {
        document.getElementById('pantalla-login').style.display = 'flex';
        document.getElementById('app-principal').classList.add('oculto');
    }
});

window.iniciarSesionGoogle = () => signInWithPopup(auth, provider);
window.cerrarSesion = () => signOut(auth);

// --- VINCULACIÓN ---
window.crearNuevoEspacio = async () => {
    const cod = Math.random().toString(36).substring(2, 8).toUpperCase();
    const batch = writeBatch(db);
    
    batch.set(doc(db, "espacios", cod), { 
        miembros: [window.usuarioLogueado.uid], 
        nombres: [window.usuarioLogueado.displayName.split(" ")[0]],
        creado: new Date()
    });
    batch.set(doc(db, "usuarios", window.usuarioLogueado.uid), { espacioId: cod }, { merge: true });
    batch.set(doc(db, "espacios", cod, "sistema", "configuracion"), {
        categorias: { 
            gasto: { "Hogar": ["Renta", "Luz"], "Comida": ["Súper", "Restaurantes"] },
            ingreso: { "Trabajo": ["Sueldo", "Bonos"] }
        },
        tiendas: ["Amazon", "Walmart"],
        cuentas: [{nombre: "Efectivo", perfil: "compartida"}]
    });
    
    await batch.commit();
    iniciarAppPrincipal(cod, window.usuarioLogueado);
};

window.unirseEspacio = async () => {
    const cod = document.getElementById('input-codigo-unirse').value.toUpperCase().trim();
    if(!cod) return;
    const snap = await getDoc(doc(db, "espacios", cod));
    if (snap.exists()) {
        await updateDoc(doc(db, "espacios", cod), { 
            miembros: arrayUnion(window.usuarioLogueado.uid),
            nombres: arrayUnion(window.usuarioLogueado.displayName.split(" ")[0])
        });
        await updateDoc(doc(db, "usuarios", window.usuarioLogueado.uid), { espacioId: cod });
        iniciarAppPrincipal(cod, window.usuarioLogueado);
    } else alert("El código no existe.");
};

// --- CORE APP ---
function iniciarAppPrincipal(espacioId, user) {
    window.espacioActual = espacioId;
    document.getElementById('pantalla-login').style.display = 'none';
    document.getElementById('pantalla-vinculacion').style.display = 'none';
    document.getElementById('app-principal').classList.remove('oculto');
    document.getElementById('codigo-pareja').innerText = espacioId;
    document.getElementById('titulo-saludo').innerText = `Hola, ${user.displayName.split(" ")[0]} 👋`;

    // Escuchar Configuración
    onSnapshot(doc(db, "espacios", espacioId, "sistema", "configuracion"), (docSnap) => {
        if (docSnap.exists()) {
            window.configuracionGlobal = docSnap.data();
            renderizarConfiguracionUI();
            actualizarDatalists();
        }
    });

    // Escuchar Movimientos
    const q = query(collection(db, "espacios", espacioId, "movimientos"), orderBy("fecha", "desc"));
    onSnapshot(q, (snap) => {
        let tIng = 0, tGas = 0, saldosCuentas = {};
        const contHist = document.getElementById('contenedor-historial');
        const contMini = document.getElementById('resumen-ultimos');
        
        contHist.innerHTML = ''; contMini.innerHTML = '';
        window.movimientosActuales = {};

        snap.forEach(dSnap => {
            const d = dSnap.data();
            const id = dSnap.id;
            window.movimientosActuales[id] = d;

            const esIng = d.tipo === "ingreso";
            if(esIng) tIng += d.cantidad; else tGas += d.cantidad;
            
            if(d.cuenta) {
                saldosCuentas[d.cuenta] = (saldosCuentas[d.cuenta] || 0) + (esIng ? d.cantidad : -d.cantidad);
            }

            const html = `
                <div class="movimiento-mini" onclick="abrirModalEditar('${id}')">
                    <div>
                        <h5>${d.tienda || d.categoria}</h5>
                        <p>${d.cuenta} • ${d.concepto || d.subcategoria || ''}</p>
                    </div>
                    <div style="color:${esIng ? 'var(--income)':'var(--expense)'}; font-weight:800;">
                        ${esIng ? '+':'-'}$${d.cantidad.toLocaleString()}
                    </div>
                </div>`;
            contHist.innerHTML += html;
            if(contMini.children.length < 5) contMini.innerHTML += html;
        });

        document.getElementById('txt-saldo-total').innerText = `$${(tIng - tGas).toLocaleString()}`;
        renderizarSaldosPerfiles(saldosCuentas);
    });
}

function renderizarSaldosPerfiles(saldos) {
    const cont1 = document.getElementById('contenedor-cuentas-hombre');
    const cont2 = document.getElementById('contenedor-cuentas-pareja');
    cont1.innerHTML = ''; cont2.innerHTML = '';
    let tot1 = 0, tot2 = 0;

    (window.configuracionGlobal.cuentas || []).forEach(c => {
        const val = saldos[c.nombre] || 0;
        const html = `<div class="cuenta-item"><span>${c.nombre}</span><b>$${val.toLocaleString()}</b></div>`;
        
        if(c.perfil === 'perfil1') { cont1.innerHTML += html; tot1 += val; }
        else if(c.perfil === 'perfil2') { cont2.innerHTML += html; tot2 += val; }
        else { cont1.innerHTML += html; cont2.innerHTML += html; }
    });

    document.getElementById('perfil-1-total').innerText = `$${tot1.toLocaleString()}`;
    document.getElementById('perfil-2-total').innerText = `$${tot2.toLocaleString()}`;
}

// --- GESTIÓN DE MODALES Y FORMULARIOS ---
window.actualizarListasFormulario = () => {
    const tipo = document.getElementById('tipo-mov').value;
    const cSel = document.getElementById('cat-mov');
    const uSel = document.getElementById('cuenta-mov');
    
    cSel.innerHTML = '<option value="">Categoría...</option>';
    uSel.innerHTML = '<option value="">Selecciona Cuenta...</option>';

    (window.configuracionGlobal.cuentas || []).forEach(c => {
        uSel.innerHTML += `<option value="${c.nombre}">${c.nombre}</option>`;
    });

    const cats = window.configuracionGlobal.categorias[tipo] || {};
    Object.keys(cats).forEach(c => cSel.innerHTML += `<option value="${c}">${c}</option>`);

    cSel.onchange = () => {
        const sSel = document.getElementById('subcat-mov');
        sSel.innerHTML = '<option value="">Subcategoría (opcional)</option>';
        if(cats[cSel.value]) {
            cats[cSel.value].forEach(s => sSel.innerHTML += `<option value="${s}">${s}</option>`);
        }
    };
};

window.guardarMovimiento = async (e) => {
    e.preventDefault();
    const cant = parseFloat(e.target.querySelector('input[type="number"]').value);
    const data = {
        tipo: document.getElementById('tipo-mov').value,
        cantidad: cant,
        cuenta: document.getElementById('cuenta-mov').value,
        categoria: document.getElementById('cat-mov').value,
        subcategoria: document.getElementById('subcat-mov').value,
        tienda: document.getElementById('tienda-mov').value,
        concepto: document.getElementById('concepto-mov').value,
        fecha: new Date(),
        autor: window.usuarioLogueado.uid
    };
    await addDoc(collection(db, "espacios", window.espacioActual, "movimientos"), data);
    cerrarModal('modal-gasto'); e.target.reset();
};

window.abrirModalEditar = (id) => {
    const d = window.movimientosActuales[id];
    document.getElementById('edit-id').value = id;
    document.getElementById('edit-notas').value = d.concepto || '';
    abrirModal('modal-editar');
};

window.guardarEdicionMovimiento = async (e) => {
    e.preventDefault();
    const id = document.getElementById('edit-id').value;
    await updateDoc(doc(db, "espacios", window.espacioActual, "movimientos", id), {
        concepto: document.getElementById('edit-notas').value
    });
    cerrarModal('modal-editar');
};

// --- CONFIGURACIÓN ---
window.guardarNuevaCuenta = async (e) => {
    e.preventDefault();
    const n = document.getElementById('nueva-cuenta-nombre').value.trim();
    const p = document.getElementById('nueva-cuenta-perfil').value;
    const nuevas = [...(window.configuracionGlobal.cuentas || []), {nombre: n, perfil: p}];
    await updateDoc(doc(db, "espacios", window.espacioActual, "sistema", "configuracion"), { cuentas: nuevas });
    cerrarModal('modal-cuenta'); e.target.reset();
};

window.guardarNuevaCategoria = async (e) => {
    e.preventDefault();
    const t = document.getElementById('nueva-cat-tipo').value;
    const n = document.getElementById('nueva-cat-nombre').value.trim();
    const s = document.getElementById('nueva-cat-subs').value.split(",").map(x => x.trim()).filter(x => x);
    
    let cats = {...window.configuracionGlobal.categorias};
    cats[t][n] = s;
    await updateDoc(doc(db, "espacios", window.espacioActual, "sistema", "configuracion"), { categorias: cats });
    cerrarModal('modal-categoria'); e.target.reset();
};

window.guardarNuevaTienda = async (e) => {
    e.preventDefault();
    const n = document.getElementById('nueva-tienda-nombre').value.trim();
    await updateDoc(doc(db, "espacios", window.espacioActual, "sistema", "configuracion"), { tiendas: arrayUnion(n) });
    cerrarModal('modal-tienda'); e.target.reset();
};

function renderizarConfiguracionUI() {
    // Cuentas
    const cCont = document.getElementById('lista-cuentas-config');
    cCont.innerHTML = '';
    (window.configuracionGlobal.cuentas || []).forEach(c => {
        cCont.innerHTML += `<div class="chip">${c.nombre} (${c.perfil})</div>`;
    });

    // Categorías
    const lG = document.getElementById('lista-cat-gastos');
    const lI = document.getElementById('lista-cat-ingresos');
    lG.innerHTML = ''; lI.innerHTML = '';
    
    Object.entries(window.configuracionGlobal.categorias.gasto).forEach(([k, v]) => {
        lG.innerHTML += `<li><b>${k}</b>: ${v.join(", ")}</li>`;
    });
    Object.entries(window.configuracionGlobal.categorias.ingreso).forEach(([k, v]) => {
        lI.innerHTML += `<li><b>${k}</b>: ${v.join(", ")}</li>`;
    });
}

function actualizarDatalists() {
    const dl = document.getElementById('tiendas-sugeridas');
    dl.innerHTML = '';
    (window.configuracionGlobal.tiendas || []).forEach(t => dl.innerHTML += `<option value="${t}">`);
}

// --- NAVEGACIÓN ---
window.cambiarSeccion = (id, el) => {
    document.querySelectorAll('main section').forEach(s => s.style.display = 'none');
    document.getElementById(id).style.display = 'block';
    document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
    el.classList.add('active');
};

window.abrirModal = (id) => document.getElementById(id).classList.add('activo');
window.cerrarModal = (id) => document.getElementById(id).classList.remove('activo');
window.abrirModalGasto = () => { actualizarListasFormulario(); abrirModal('modal-gasto'); };
window.abrirModalCategoria = (tipo) => { document.getElementById('nueva-cat-tipo').value = tipo; abrirModal('modal-categoria'); };
window.abrirModalTienda = () => abrirModal('modal-tienda');
window.toggleCuentasPerfil = (n) => {
    const d = document.getElementById(`cuentas-perfil-${n}`);
    d.style.display = d.style.display === 'none' ? 'block' : 'none';
};

window.borrarRegistro = async (coll, id, modalId) => {
    if(confirm("¿Estás seguro de eliminar esto?")) {
        await deleteDoc(doc(db, "espacios", window.espacioActual, coll, id));
        cerrarModal(modalId);
    }
};

window.copiarCodigoPareja = () => {
    navigator.clipboard.writeText(window.espacioActual);
    alert("¡Código copiado!");
};