export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6">
      <div className="max-w-md w-full bg-white rounded-3xl shadow-xl p-8 text-center border border-slate-100">
        <h1 className="text-4xl font-bold text-indigo-600 mb-2">Gastos Duo ✨</h1>
        <p className="text-slate-500 text-lg">Hola Sergio, bienvenidos a su nueva app financiera.</p>
        
        <div className="mt-8 p-4 bg-indigo-50 rounded-2xl border border-indigo-100">
          <p className="text-indigo-700 font-medium">Próximo paso:</p>
          <p className="text-indigo-600/80 text-sm">Conectar la base de datos para el balance real.</p>
        </div>

        <button className="mt-8 w-full py-4 bg-indigo-600 text-white rounded-2xl font-semibold shadow-lg shadow-indigo-200 hover:bg-indigo-700 transition-all">
          Registrar primer gasto
        </button>
      </div>
    </main>
  );
}