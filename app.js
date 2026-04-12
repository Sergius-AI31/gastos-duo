import { initializeApp } from "https://www.gstatic.com/firebasejs/10.10.0/firebase-app.js";
import { getFirestore, collection, addDoc, onSnapshot, query, orderBy, doc, updateDoc, deleteDoc, getDoc, arrayUnion, writeBatch } from "https://www.gstatic.com/firebasejs/10.10.0/firebase-firestore.js";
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

window.usuarioLogueado = null;
window.espacioActual = null;
window.configuracionGlobal = { categorias: { gasto: {}, ingreso: {} }, tiendas: [], cuentas: [] };
window.movimientosActuales = {};
window.recurrentesActuales = {};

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
        document.getElementById('pantalla-vinculacion').style.display = 'none';
        document.getElementById('app-principal').classList.add('oculto');
    }
});

window.iniciarSesionGoogle = () => signInWithPopup(auth, provider);
window.cerrarSesion = () => signOut(auth);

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
        cuentas: [{ nombre: "Efectivo", perfil: "perfil1" }, { nombre: "Cuenta Conjunta", perfil: "compartida" }]
    });

    await batch.commit();
    iniciarAppPrincipal(cod, window.usuarioLogueado);
};

window.unirseEspacio = async () => {
    const cod = document.getElementById('input-codigo-unirse').value.toUpperCase().trim();
    if (!cod) return;

    const snap = await getDoc(doc(db, "espacios", cod));
    if (!snap.exists()) {
        alert("El código no existe.");
        return;
    }

    await updateDoc(doc(db, "espacios", cod), {
        miembros: arrayUnion(window.usuarioLogueado.uid),
        nombres: arrayUnion(window.usuarioLogueado.displayName.split(" ")[0])
    });
    await updateDoc(doc(db, "usuarios", window.usuarioLogueado.uid), { espacioId: cod });
    iniciarAppPrincipal(cod, window.usuarioLogueado);
};

async function iniciarAppPrincipal(espacioId, user) {
    window.espacioActual = espacioId;
    document.getElementById('pantalla-login').style.display = 'none';
    document.getElementById('pantalla-vinculacion').style.display = 'none';
    document.getElementById('app-principal').classList.remove('oculto');
    document.getElementById('codigo-pareja').innerText = espacioId;
    document.getElementById('titulo-saludo').innerText = `Hola, ${user.displayName.split(" ")[0]} 👋`;

    onSnapshot(doc(db, "espacios", espacioId, "sistema", "configuracion"), (docSnap) => {
        if (!docSnap.exists()) return;
        window.configuracionGlobal = docSnap.data();
        renderizarConfiguracionUI();
        actualizarDatalists();
        cargarCuentasEnRecurrentes();
    });

    const qMovs = query(collection(db, "espacios", espacioId, "movimientos"), orderBy("fecha", "desc"));
    onSnapshot(qMovs, (snap) => procesarMovimientos(snap));

    const qRec = query(collection(db, "espacios", espacioId, "recurrentes"), orderBy("diaPago", "asc"));
    onSnapshot(qRec, (snap) => {
        window.recurrentesActuales = {};
        const cont = document.getElementById('contenedor-recurrentes');
        cont.innerHTML = '';
        snap.forEach((rDoc) => {
            const r = rDoc.data();
            window.recurrentesActuales[rDoc.id] = r;
            cont.innerHTML += `
                <div class="recurrente-card">
                    <div>
                        <strong>${r.nombre}</strong>
                        <small>Día ${r.diaPago} • ${r.cuenta}</small>
                    </div>
                    <div class="monto-badge" style="color:var(--expense)">-$${Number(r.monto || 0).toLocaleString()}</div>
                </div>`;
        });

        if (!snap.size) {
            cont.innerHTML = `<p class="chart-empty">Aún no tienes gastos recurrentes configurados.</p>`;
        }
    });
}

function procesarMovimientos(snap) {
    let tIng = 0;
    let tGas = 0;
    const saldosCuentas = {};
    const gastosPorCategoria = {};
    const gastosPorCuenta = {};

    const contHist = document.getElementById('contenedor-historial');
    const contMini = document.getElementById('resumen-ultimos');
    contHist.innerHTML = '';
    contMini.innerHTML = '';
    window.movimientosActuales = {};

    let index = 0;
    snap.forEach((dSnap) => {
        const d = dSnap.data();
        const id = dSnap.id;
        const esIng = d.tipo === "ingreso";
        window.movimientosActuales[id] = d;

        if (esIng) tIng += d.cantidad;
        else tGas += d.cantidad;

        if (d.cuenta) {
            saldosCuentas[d.cuenta] = (saldosCuentas[d.cuenta] || 0) + (esIng ? d.cantidad : -d.cantidad);
        }

        if (!esIng) {
            const cat = d.categoria || 'Sin categoría';
            gastosPorCategoria[cat] = (gastosPorCategoria[cat] || 0) + d.cantidad;
            const cta = d.cuenta || 'Sin cuenta';
            gastosPorCuenta[cta] = (gastosPorCuenta[cta] || 0) + d.cantidad;
        }

        const html = crearFilaMovimiento(id, d, esIng);
        contHist.innerHTML += html;
        if (index < 3) contMini.innerHTML += html;
        index += 1;
    });

    document.getElementById('conteo-historial').innerText = `${Object.keys(window.movimientosActuales).length} registros`;
    if (!index) {
        contHist.innerHTML = '<p class="chart-empty">No hay movimientos todavía.</p>';
        contMini.innerHTML = '<p class="chart-empty">Registra tu primer movimiento para verlo aquí.</p>';
    }

    const saldo = tIng - tGas;
    document.getElementById('txt-saldo-total').innerText = `$${saldo.toLocaleString()}`;
    document.getElementById('saldo-desglose').innerText = `Ingresos $${tIng.toLocaleString()} • Gastos $${tGas.toLocaleString()}`;

    renderizarSaldosPerfiles(saldosCuentas);
    renderizarGrafica('grafica-categorias', gastosPorCategoria, 'Top por categoría');
    renderizarGrafica('grafica-cuentas', gastosPorCuenta, 'Top por cuenta');
}

function crearFilaMovimiento(id, d, esIng) {
    return `
        <div class="movimiento-mini" onclick="abrirModalEditar('${id}')">
            <div>
                <h5>${d.tienda || d.categoria || 'Movimiento'}</h5>
                <p>${d.cuenta || 'Sin cuenta'} • ${d.concepto || d.subcategoria || 'Sin detalle'}</p>
            </div>
            <div class="monto-badge" style="color:${esIng ? 'var(--income)' : 'var(--expense)'};">
                ${esIng ? '+' : '-'}$${Number(d.cantidad || 0).toLocaleString()}
            </div>
        </div>`;
}

function renderizarGrafica(idContenedor, dataset, titulo) {
    const cont = document.getElementById(idContenedor);
    const entries = Object.entries(dataset).sort((a, b) => b[1] - a[1]).slice(0, 5);

    if (!entries.length) {
        cont.innerHTML = `<p class="chart-empty">${titulo}: sin datos aún.</p>`;
        return;
    }

    const max = entries[0][1];
    cont.innerHTML = entries.map(([label, value]) => {
        const width = Math.max((value / max) * 100, 6);
        return `<div class="chart-row"><span>${label}</span><div class="bar-track"><div class="bar-fill" style="width:${width}%"></div></div><b>$${value.toLocaleString()}</b></div>`;
    }).join('');
}

function renderizarSaldosPerfiles(saldos) {
    const cont1 = document.getElementById('contenedor-cuentas-hombre');
    const cont2 = document.getElementById('contenedor-cuentas-pareja');
    cont1.innerHTML = '';
    cont2.innerHTML = '';
    let tot1 = 0;
    let tot2 = 0;

    (window.configuracionGlobal.cuentas || []).forEach((c) => {
        const val = Number(saldos[c.nombre] || 0);
        const html = `<div class="cuenta-item"><span>${c.nombre}</span><b>$${val.toLocaleString()}</b></div>`;

        if (c.perfil === 'perfil1') {
            cont1.innerHTML += html;
            tot1 += val;
        } else if (c.perfil === 'perfil2') {
            cont2.innerHTML += html;
            tot2 += val;
        } else {
            cont1.innerHTML += html;
            cont2.innerHTML += html;
            tot1 += val;
            tot2 += val;
        }
    });

    document.getElementById('perfil-1-total').innerText = `$${tot1.toLocaleString()}`;
    document.getElementById('perfil-2-total').innerText = `$${tot2.toLocaleString()}`;
}

window.actualizarListasFormulario = () => {
    const tipo = document.getElementById('tipo-mov').value;
    const catSel = document.getElementById('cat-mov');
    const cuentaSel = document.getElementById('cuenta-mov');

    catSel.innerHTML = '<option value="">Categoría...</option>';
    cuentaSel.innerHTML = '<option value="">Selecciona Cuenta...</option>';

    (window.configuracionGlobal.cuentas || []).forEach((c) => {
        cuentaSel.innerHTML += `<option value="${c.nombre}">${c.nombre}</option>`;
    });

    const cats = window.configuracionGlobal.categorias[tipo] || {};
    Object.keys(cats).forEach((c) => { catSel.innerHTML += `<option value="${c}">${c}</option>`; });

    catSel.onchange = () => {
        const subSel = document.getElementById('subcat-mov');
        subSel.innerHTML = '<option value="">Subcategoría (opcional)</option>';
        (cats[catSel.value] || []).forEach((s) => { subSel.innerHTML += `<option value="${s}">${s}</option>`; });
    };
};

window.guardarMovimiento = async (e) => {
    e.preventDefault();
    const cant = parseFloat(e.target.querySelector('input[type="number"]').value || '0');
    if (!cant) return;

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
    cerrarModal('modal-gasto');
    e.target.reset();
};

window.abrirModalEditar = (id) => {
    const d = window.movimientosActuales[id] || {};
    document.getElementById('edit-id').value = id;
    document.getElementById('edit-concepto').value = d.concepto || '';
    document.getElementById('edit-notas').value = d.detalles || '';
    abrirModal('modal-editar');
};

window.guardarEdicionMovimiento = async (e) => {
    e.preventDefault();
    const id = document.getElementById('edit-id').value;
    await updateDoc(doc(db, "espacios", window.espacioActual, "movimientos", id), {
        concepto: document.getElementById('edit-concepto').value,
        detalles: document.getElementById('edit-notas').value
    });
    cerrarModal('modal-editar');
};

window.guardarRecurrente = async (e) => {
    e.preventDefault();
    const data = {
        nombre: document.getElementById('recurrente-nombre').value,
        monto: Number(document.getElementById('recurrente-monto').value),
        diaPago: Number(document.getElementById('recurrente-dia').value),
        cuenta: document.getElementById('recurrente-cuenta').value,
        creadoPor: window.usuarioLogueado.uid,
        fechaCreacion: new Date()
    };
    await addDoc(collection(db, 'espacios', window.espacioActual, 'recurrentes'), data);
    cerrarModal('modal-recurrente');
    e.target.reset();
};

window.guardarNuevaCuenta = async (e) => {
    e.preventDefault();
    const nombre = document.getElementById('nueva-cuenta-nombre').value.trim();
    const perfil = document.getElementById('nueva-cuenta-perfil').value;
    if (!nombre) return;

    const nuevas = [...(window.configuracionGlobal.cuentas || []), { nombre, perfil }];
    await updateDoc(doc(db, "espacios", window.espacioActual, "sistema", "configuracion"), { cuentas: nuevas });
    cerrarModal('modal-cuenta');
    e.target.reset();
};

window.guardarNuevaCategoria = async (e) => {
    e.preventDefault();
    const tipo = document.getElementById('nueva-cat-tipo').value;
    const nombre = document.getElementById('nueva-cat-nombre').value.trim();
    const subs = document.getElementById('nueva-cat-subs').value.split(",").map(x => x.trim()).filter(Boolean);

    const cats = { ...window.configuracionGlobal.categorias };
    cats[tipo][nombre] = subs;
    await updateDoc(doc(db, "espacios", window.espacioActual, "sistema", "configuracion"), { categorias: cats });
    cerrarModal('modal-categoria');
    e.target.reset();
};

window.guardarNuevaTienda = async (e) => {
    e.preventDefault();
    const n = document.getElementById('nueva-tienda-nombre').value.trim();
    if (!n) return;

    await updateDoc(doc(db, "espacios", window.espacioActual, "sistema", "configuracion"), { tiendas: arrayUnion(n) });
    cerrarModal('modal-tienda');
    e.target.reset();
};

function renderizarConfiguracionUI() {
    const cCont = document.getElementById('lista-cuentas-config');
    cCont.innerHTML = '';
    (window.configuracionGlobal.cuentas || []).forEach((c) => {
        cCont.innerHTML += `<div class="chip">${c.nombre} (${c.perfil})</div>`;
    });

    const lg = document.getElementById('lista-cat-gastos');
    const li = document.getElementById('lista-cat-ingresos');
    const lt = document.getElementById('lista-tiendas-config');
    lg.innerHTML = '';
    li.innerHTML = '';
    lt.innerHTML = '';

    Object.entries(window.configuracionGlobal.categorias.gasto || {}).forEach(([k, v]) => {
        lg.innerHTML += `<li><b>${k}</b>: ${(v || []).join(', ')}</li>`;
    });
    Object.entries(window.configuracionGlobal.categorias.ingreso || {}).forEach(([k, v]) => {
        li.innerHTML += `<li><b>${k}</b>: ${(v || []).join(', ')}</li>`;
    });
    (window.configuracionGlobal.tiendas || []).forEach((t) => {
        lt.innerHTML += `<div class="chip">${t}</div>`;
    });
}

function actualizarDatalists() {
    const dl = document.getElementById('tiendas-sugeridas');
    dl.innerHTML = '';
    (window.configuracionGlobal.tiendas || []).forEach((t) => {
        dl.innerHTML += `<option value="${t}"></option>`;
    });
}

function cargarCuentasEnRecurrentes() {
    const select = document.getElementById('recurrente-cuenta');
    if (!select) return;
    select.innerHTML = '<option value="">Cuenta</option>';
    (window.configuracionGlobal.cuentas || []).forEach((c) => {
        select.innerHTML += `<option value="${c.nombre}">${c.nombre}</option>`;
    });
}

window.cambiarSeccion = (id, el) => {
    document.querySelectorAll('main section').forEach((s) => { s.style.display = 'none'; });
    document.getElementById(id).style.display = 'block';
    document.querySelectorAll('.nav-item').forEach((i) => i.classList.remove('active'));
    if (el) el.classList.add('active');
};

window.abrirModal = (id) => document.getElementById(id).classList.add('activo');
window.cerrarModal = (id) => document.getElementById(id).classList.remove('activo');
window.abrirModalGasto = () => { actualizarListasFormulario(); abrirModal('modal-gasto'); };
window.abrirModalCuenta = () => abrirModal('modal-cuenta');
window.abrirModalCategoria = (tipo) => {
    document.getElementById('nueva-cat-tipo').value = tipo;
    abrirModal('modal-categoria');
};
window.abrirModalTienda = () => abrirModal('modal-tienda');
window.abrirModalRecurrente = () => {
    cargarCuentasEnRecurrentes();
    abrirModal('modal-recurrente');
};
window.toggleCuentasPerfil = (n) => {
    const d = document.getElementById(`cuentas-perfil-${n}`);
    d.style.display = d.style.display === 'none' ? 'block' : 'none';
};

window.borrarRegistro = async (coll, id, modalId) => {
    if (!confirm("¿Estás seguro de eliminar esto?")) return;
    await deleteDoc(doc(db, "espacios", window.espacioActual, coll, id));
    cerrarModal(modalId);
};

window.copiarCodigoPareja = () => {
    navigator.clipboard.writeText(window.espacioActual);
    alert("¡Código copiado!");
};
