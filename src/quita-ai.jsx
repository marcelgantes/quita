import { useState, useEffect, useMemo } from "react";

const STORAGE_KEY = "quitaai_debts_v1";

const CATEGORIES = [
  { id: "cartao", label: "Cartão", emoji: "💳" },
  { id: "emprestimo", label: "Empréstimo", emoji: "🏦" },
  { id: "financiamento", label: "Financiamento", emoji: "🏠" },
  { id: "conta", label: "Conta", emoji: "📄" },
  { id: "pessoa", label: "Pessoa física", emoji: "🤝" },
  { id: "outro", label: "Outro", emoji: "📦" },
];

const MONTHS = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

function formatBRL(val) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val || 0);
}

function getDaysUntil(day) {
  const today = new Date();
  const next = new Date(today.getFullYear(), today.getMonth(), day);
  if (next < today) next.setMonth(next.getMonth() + 1);
  return Math.ceil((next - today) / (1000 * 60 * 60 * 24));
}

function getUrgencyColor(days) {
  if (days <= 3) return "#ef4444";
  if (days <= 7) return "#f97316";
  if (days <= 15) return "#eab308";
  return "#22c55e";
}

export default function QuitaAI() {
  const [debts, setDebts] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  const [view, setView] = useState("dashboard"); // dashboard | add | detail | settings
  const [selectedDebt, setSelectedDebt] = useState(null);
  const [form, setForm] = useState({
    name: "", category: "cartao", monthly: "", totalInstallments: "", paidInstallments: "", dueDay: "", notes: ""
  });
  const [toast, setToast] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(debts)); } catch {}
  }, [debts]);

  useEffect(() => {
    if (toast) { const t = setTimeout(() => setToast(null), 2800); return () => clearTimeout(t); }
  }, [toast]);

  // helper: derive total, paid, remaining from installments
  function debtCalc(d) {
    const monthly = parseFloat(d.monthly || 0);
    const total = monthly * parseInt(d.totalInstallments || 0);
    const paid = monthly * parseInt(d.paidInstallments || 0);
    const rem = Math.max(0, total - paid);
    const pct = total > 0 ? Math.min(100, (paid / total) * 100) : 0;
    const installmentsLeft = Math.max(0, parseInt(d.totalInstallments || 0) - parseInt(d.paidInstallments || 0));
    return { monthly, total, paid, rem, pct, installmentsLeft };
  }

  const stats = useMemo(() => {
    const totalDebt = debts.reduce((s, d) => s + debtCalc(d).rem, 0);
    const monthlyCommitment = debts.reduce((s, d) => {
      const { rem, monthly } = debtCalc(d);
      return s + (rem > 0 ? monthly : 0);
    }, 0);
    const soonest = debts
      .filter(d => d.dueDay && debtCalc(d).rem > 0)
      .map(d => ({ ...d, days: getDaysUntil(parseInt(d.dueDay)) }))
      .sort((a, b) => a.days - b.days)
      .slice(0, 3);

    let projection = [];
    let remaining = debts.map(d => ({
      ...d, rem: debtCalc(d).rem, monthly: debtCalc(d).monthly,
    }));
    const today = new Date();
    for (let m = 0; m < 48; m++) {
      const date = new Date(today.getFullYear(), today.getMonth() + m, 1);
      const label = `${MONTHS[date.getMonth()]}/${date.getFullYear().toString().slice(2)}`;
      const total = remaining.reduce((s, d) => s + Math.max(0, d.rem), 0);
      projection.push({ label, total, month: m });
      remaining = remaining.map(d => ({ ...d, rem: Math.max(0, d.rem - d.monthly) }));
      if (total <= 0) break;
    }

    return { totalDebt, monthlyCommitment, soonest, projection };
  }, [debts]);

  function addDebt() {
    if (!form.name.trim() || !form.monthly || !form.totalInstallments) {
      setToast({ msg: "Preencha nome, parcela e número de parcelas.", type: "error" });
      return;
    }
    const newDebt = {
      id: Date.now(),
      name: form.name.trim(),
      category: form.category,
      monthly: parseFloat(form.monthly),
      totalInstallments: parseInt(form.totalInstallments),
      paidInstallments: parseInt(form.paidInstallments) || 0,
      dueDay: form.dueDay ? parseInt(form.dueDay) : null,
      notes: form.notes,
      createdAt: new Date().toISOString(),
    };
    setDebts(prev => [...prev, newDebt]);
    setForm({ name: "", category: "cartao", monthly: "", totalInstallments: "", paidInstallments: "", dueDay: "", notes: "" });
    setView("dashboard");
    setToast({ msg: `"${newDebt.name}" adicionada! 💪`, type: "success" });
  }

  function payInstallment(id) {
    setDebts(prev => prev.map(d => {
      if (d.id !== id) return d;
      const newPaid = Math.min(parseInt(d.paidInstallments || 0) + 1, parseInt(d.totalInstallments || 0));
      return { ...d, paidInstallments: newPaid };
    }));
    setToast({ msg: "Parcela registrada! 🎉", type: "success" });
  }

  function deleteDebt(id) {
    const debt = debts.find(d => d.id === id);
    setDebts(prev => prev.filter(d => d.id !== id));
    setView("dashboard");
    setSelectedDebt(null);
    setConfirmDelete(null);
    setToast({ msg: `"${debt?.name}" removida.`, type: "info" });
  }

  function exportData() {
    const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), debts }, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `quita-backup-${new Date().toISOString().slice(0,10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setToast({ msg: "Backup exportado! 💾", type: "success" });
  }

  function importData(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        const imported = parsed.debts || parsed;
        if (!Array.isArray(imported)) throw new Error("Formato inválido");
        setDebts(imported);
        setToast({ msg: `${imported.length} dívidas importadas! ✅`, type: "success" });
      } catch {
        setToast({ msg: "Arquivo inválido. Use um backup do Quita.", type: "error" });
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }


    setSelectedDebt(debt);
    setView("detail");
  }

  const cat = (id) => CATEGORIES.find(c => c.id === id) || CATEGORIES[5];

  // Max for chart
  const chartMax = stats.projection[0]?.total || 1;

  return (
    <div style={{
      minHeight: "100vh",
      background: "#0f0f13",
      fontFamily: "'DM Sans', 'Segoe UI', sans-serif",
      color: "#f0f0f0",
      maxWidth: 480,
      margin: "0 auto",
      position: "relative",
      paddingBottom: 90,
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&family=Syne:wght@700;800&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        input, select, textarea { outline: none; }
        button { cursor: pointer; border: none; background: none; }
        ::-webkit-scrollbar { width: 0; }
        .debt-card { transition: transform 0.15s, box-shadow 0.15s; }
        .debt-card:active { transform: scale(0.97); }
        .pill-btn { transition: background 0.2s, color 0.2s; }
        .pill-btn:hover { opacity: 0.85; }
        .pay-btn { transition: all 0.2s; }
        .pay-btn:hover { filter: brightness(1.1); }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(24px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes fadeIn {
          from { opacity: 0; } to { opacity: 1; }
        }
        .animate-up { animation: slideUp 0.35s ease both; }
        .toast { animation: slideUp 0.3s ease both; }
        .progress-fill { transition: width 0.8s cubic-bezier(0.4,0,0.2,1); }
      `}</style>

      {/* TOAST */}
      {toast && (
        <div className="toast" style={{
          position: "fixed", top: 20, left: "50%", transform: "translateX(-50%)",
          background: toast.type === "error" ? "#ef4444" : toast.type === "success" ? "#22c55e" : "#6366f1",
          color: "#fff", padding: "12px 20px", borderRadius: 12, zIndex: 9999,
          fontSize: 14, fontWeight: 600, boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
          whiteSpace: "nowrap",
        }}>{toast.msg}</div>
      )}

      {/* CONFIRM DELETE */}
      {confirmDelete && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 999,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
          animation: "fadeIn 0.2s ease"
        }}>
          <div style={{ background: "#1a1a24", borderRadius: 20, padding: 28, width: "100%", maxWidth: 340 }}>
            <div style={{ fontSize: 32, marginBottom: 12 }}>{confirmDelete === "all" ? "⚠️" : "🗑️"}</div>
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>
              {confirmDelete === "all" ? "Apagar tudo?" : "Remover dívida?"}
            </div>
            <div style={{ fontSize: 14, color: "#888", marginBottom: 24 }}>
              {confirmDelete === "all"
                ? "Todos os dados serão excluídos permanentemente. Exporte um backup antes!"
                : `"${debts.find(d => d.id === confirmDelete)?.name}" será excluída permanentemente.`}
            </div>
            <div style={{ display: "flex", gap: 12 }}>
              <button onClick={() => setConfirmDelete(null)} style={{
                flex: 1, padding: "12px 0", borderRadius: 12, background: "#2a2a35",
                color: "#ccc", fontSize: 15, fontWeight: 600
              }}>Cancelar</button>
              <button onClick={() => {
                if (confirmDelete === "all") {
                  setDebts([]);
                  setConfirmDelete(null);
                  setToast({ msg: "Todos os dados apagados.", type: "info" });
                } else {
                  deleteDebt(confirmDelete);
                }
              }} style={{
                flex: 1, padding: "12px 0", borderRadius: 12, background: "#ef4444",
                color: "#fff", fontSize: 15, fontWeight: 600
              }}>Apagar</button>
            </div>
          </div>
        </div>
      )}

      {/* ===== DASHBOARD ===== */}
      {view === "dashboard" && (
        <div className="animate-up">
          {/* Header */}
          <div style={{ padding: "28px 24px 0" }}>
            <div style={{ fontFamily: "'Syne', sans-serif", fontSize: 26, fontWeight: 800, letterSpacing: -1 }}>
              Quita<span style={{ color: "#6366f1" }}>.</span>
            </div>
            <div style={{ fontSize: 13, color: "#666", marginTop: 2 }}>seu painel de liberdade financeira</div>
          </div>

          {/* Hero Card */}
          <div style={{
            margin: "20px 16px 0",
            background: "linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)",
            borderRadius: 24, padding: "24px 24px 20px",
            boxShadow: "0 12px 40px rgba(99,102,241,0.35)",
          }}>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,0.7)", fontWeight: 500, marginBottom: 4 }}>
              DÍVIDA TOTAL RESTANTE
            </div>
            <div style={{ fontFamily: "'Syne', sans-serif", fontSize: 38, fontWeight: 800, letterSpacing: -1, lineHeight: 1.1 }}>
              {formatBRL(stats.totalDebt)}
            </div>
            <div style={{ display: "flex", gap: 20, marginTop: 16 }}>
              <div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>PARCELA MENSAL</div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>{formatBRL(stats.monthlyCommitment)}</div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>DÍVIDAS ATIVAS</div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>
                  {debts.filter(d => debtCalc(d).rem > 0).length}
                </div>
              </div>
              {stats.projection.length > 1 && (
                <div>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>LIVRE EM</div>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>
                    {stats.projection.length - 1}m
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Vencimentos próximos */}
          {stats.soonest.length > 0 && (
            <div style={{ padding: "20px 16px 0" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#666", letterSpacing: 1, marginBottom: 10 }}>
                VENCIMENTOS PRÓXIMOS
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {stats.soonest.map(d => (
                  <button key={d.id} onClick={() => openDetail(d)} style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                    background: "#1a1a24", borderRadius: 14, padding: "12px 16px", textAlign: "left"
                  }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ fontSize: 20 }}>{cat(d.category).emoji}</span>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 600 }}>{d.name}</div>
                        <div style={{ fontSize: 12, color: "#666" }}>dia {d.dueDay} · {formatBRL(d.monthly)}</div>
                      </div>
                    </div>
                    <div style={{
                      background: getUrgencyColor(d.days) + "22",
                      color: getUrgencyColor(d.days),
                      borderRadius: 8, padding: "4px 10px", fontSize: 13, fontWeight: 700
                    }}>
                      {d.days === 0 ? "Hoje!" : `${d.days}d`}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Projeção */}
          {stats.projection.length > 1 && (
            <div style={{ padding: "20px 16px 0" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#666", letterSpacing: 1, marginBottom: 12 }}>
                PROJEÇÃO DE QUITAÇÃO
              </div>
              <div style={{ background: "#1a1a24", borderRadius: 16, padding: "16px 12px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {stats.projection.slice(0, 12).map((p, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ fontSize: 11, color: "#666", width: 52, flexShrink: 0 }}>{p.label}</div>
                      <div style={{ flex: 1, background: "#2a2a35", borderRadius: 6, height: 8, overflow: "hidden" }}>
                        <div className="progress-fill" style={{
                          width: `${(p.total / chartMax) * 100}%`,
                          height: "100%",
                          background: p.total > chartMax * 0.6
                            ? "linear-gradient(90deg, #ef4444, #f97316)"
                            : p.total > chartMax * 0.3
                            ? "linear-gradient(90deg, #f97316, #eab308)"
                            : "linear-gradient(90deg, #22c55e, #6366f1)",
                          borderRadius: 6,
                          minWidth: p.total > 0 ? 6 : 0,
                        }} />
                      </div>
                      <div style={{ fontSize: 11, color: "#aaa", width: 72, textAlign: "right", flexShrink: 0 }}>
                        {formatBRL(p.total)}
                      </div>
                    </div>
                  ))}
                </div>
                {stats.projection.length > 1 && (
                  <div style={{ marginTop: 12, fontSize: 12, color: "#6366f1", fontWeight: 600, textAlign: "center" }}>
                    🎯 Livre em {stats.projection.length - 1} {stats.projection.length - 1 === 1 ? "mês" : "meses"}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Lista de dívidas */}
          <div style={{ padding: "20px 16px 0" }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "#666", letterSpacing: 1, marginBottom: 10 }}>
              SUAS DÍVIDAS
            </div>
            {debts.length === 0 ? (
              <div style={{
                background: "#1a1a24", borderRadius: 16, padding: "32px 24px",
                textAlign: "center", color: "#555"
              }}>
                <div style={{ fontSize: 40, marginBottom: 12 }}>💸</div>
                <div style={{ fontSize: 16, fontWeight: 600, color: "#777" }}>Nenhuma dívida ainda</div>
                <div style={{ fontSize: 13, marginTop: 4 }}>Toque em + para adicionar</div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {debts.map(d => {
                  const { rem, pct, monthly, installmentsLeft } = debtCalc(d);
                  const done = rem <= 0;
                  const paid = parseInt(d.paidInstallments || 0);
                  const total = parseInt(d.totalInstallments || 0);
                  return (
                    <button key={d.id} className="debt-card" onClick={() => openDetail(d)} style={{
                      background: done ? "#1a2a1a" : "#1a1a24",
                      borderRadius: 16, padding: "14px 16px", textAlign: "left",
                      border: done ? "1px solid #22c55e22" : "1px solid transparent",
                      width: "100%",
                    }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                        <span style={{ fontSize: 22 }}>{cat(d.category).emoji}</span>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 15, fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                            {d.name}
                            {done && <span style={{ fontSize: 11, background: "#22c55e22", color: "#22c55e", borderRadius: 6, padding: "2px 6px", fontWeight: 700 }}>QUITADA ✓</span>}
                          </div>
                          <div style={{ fontSize: 12, color: "#666" }}>
                            {paid}/{total} parcelas{d.dueDay ? ` · vence dia ${d.dueDay}` : ""}
                          </div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: 16, fontWeight: 700, color: done ? "#22c55e" : "#f0f0f0" }}>
                            {formatBRL(rem)}
                          </div>
                          <div style={{ fontSize: 11, color: "#666" }}>restante</div>
                        </div>
                      </div>
                      <div style={{ background: "#2a2a35", borderRadius: 6, height: 6, overflow: "hidden" }}>
                        <div className="progress-fill" style={{
                          width: `${pct}%`, height: "100%", borderRadius: 6,
                          background: done
                            ? "#22c55e"
                            : pct > 66 ? "linear-gradient(90deg,#6366f1,#22c55e)"
                            : pct > 33 ? "linear-gradient(90deg,#6366f1,#8b5cf6)"
                            : "#6366f1"
                        }} />
                      </div>
                      <div style={{ fontSize: 11, color: "#555", marginTop: 4, textAlign: "right" }}>
                        {pct.toFixed(0)}% pago · {formatBRL(monthly)}/mês
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===== ADD DEBT ===== */}
      {view === "add" && (
        <div className="animate-up" style={{ padding: "28px 16px 0" }}>
          <button onClick={() => setView("dashboard")} style={{ color: "#6366f1", fontSize: 14, fontWeight: 600, marginBottom: 20, display: "flex", alignItems: "center", gap: 4 }}>
            ← Voltar
          </button>
          <div style={{ fontFamily: "'Syne', sans-serif", fontSize: 24, fontWeight: 800, marginBottom: 4 }}>
            Nova dívida
          </div>
          <div style={{ fontSize: 13, color: "#666", marginBottom: 24 }}>Quanto mais detalhe, melhor a projeção.</div>

          {/* Category pills */}
          <div style={{ marginBottom: 20 }}>
            <label style={{ fontSize: 12, fontWeight: 700, color: "#666", letterSpacing: 1, display: "block", marginBottom: 8 }}>CATEGORIA</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {CATEGORIES.map(c => (
                <button key={c.id} className="pill-btn" onClick={() => setForm(f => ({ ...f, category: c.id }))} style={{
                  padding: "8px 14px", borderRadius: 10, fontSize: 13, fontWeight: 600,
                  background: form.category === c.id ? "#6366f1" : "#1a1a24",
                  color: form.category === c.id ? "#fff" : "#888",
                  border: `1.5px solid ${form.category === c.id ? "#6366f1" : "#2a2a35"}`,
                }}>
                  {c.emoji} {c.label}
                </button>
              ))}
            </div>
          </div>

          {[
            { key: "name", label: "NOME DA DÍVIDA", placeholder: "Ex: Cartão Nubank, Empréstimo...", type: "text" },
            { key: "monthly", label: "VALOR DA PARCELA (R$)", placeholder: "Ex: 250,00", type: "number" },
            { key: "totalInstallments", label: "TOTAL DE PARCELAS", placeholder: "Ex: 12", type: "number" },
            { key: "paidInstallments", label: "PARCELAS JÁ PAGAS", placeholder: "Ex: 3 (opcional)", type: "number" },
            { key: "dueDay", label: "DIA DE VENCIMENTO", placeholder: "Ex: 10 (opcional)", type: "number" },
          ].map(f => (
            <div key={f.key} style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 12, fontWeight: 700, color: "#666", letterSpacing: 1, display: "block", marginBottom: 6 }}>
                {f.label}
              </label>
              <input
                type={f.type}
                placeholder={f.placeholder}
                value={form[f.key]}
                onChange={e => setForm(prev => ({ ...prev, [f.key]: e.target.value }))}
                style={{
                  width: "100%", padding: "14px 16px", borderRadius: 12,
                  background: "#1a1a24", border: "1.5px solid #2a2a35",
                  color: "#f0f0f0", fontSize: 16,
                  transition: "border-color 0.2s",
                }}
                onFocus={e => e.target.style.borderColor = "#6366f1"}
                onBlur={e => e.target.style.borderColor = "#2a2a35"}
              />
            </div>
          ))}

          <div style={{ marginBottom: 24 }}>
            <label style={{ fontSize: 12, fontWeight: 700, color: "#666", letterSpacing: 1, display: "block", marginBottom: 6 }}>
              OBSERVAÇÃO (OPCIONAL)
            </label>
            <textarea
              placeholder="Ex: empréstimo no banco Bradesco..."
              value={form.notes}
              onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
              rows={2}
              style={{
                width: "100%", padding: "14px 16px", borderRadius: 12,
                background: "#1a1a24", border: "1.5px solid #2a2a35",
                color: "#f0f0f0", fontSize: 15, resize: "none",
              }}
              onFocus={e => e.target.style.borderColor = "#6366f1"}
              onBlur={e => e.target.style.borderColor = "#2a2a35"}
            />
          </div>

          {/* Preview */}
          {form.name && form.monthly && form.totalInstallments && (
            <div style={{
              background: "linear-gradient(135deg,#6366f122,#8b5cf622)",
              border: "1.5px solid #6366f144", borderRadius: 14,
              padding: "14px 16px", marginBottom: 20,
            }}>
              <div style={{ fontSize: 12, color: "#8b5cf6", fontWeight: 700, marginBottom: 4 }}>PRÉ-VISUALIZAÇÃO</div>
              <div style={{ fontSize: 15, fontWeight: 600 }}>{form.name}</div>
              <div style={{ fontSize: 13, color: "#aaa" }}>
                {formatBRL(parseFloat(form.monthly) * parseInt(form.totalInstallments))} total ·{" "}
                {formatBRL(form.monthly)}/mês ·{" "}
                {Math.max(0, parseInt(form.totalInstallments) - (parseInt(form.paidInstallments) || 0))} parcelas restantes
              </div>
            </div>
          )}

          <button onClick={addDebt} style={{
            width: "100%", padding: "16px 0", borderRadius: 14,
            background: "linear-gradient(135deg,#6366f1,#8b5cf6)",
            color: "#fff", fontSize: 17, fontWeight: 700,
            boxShadow: "0 8px 24px rgba(99,102,241,0.4)",
            marginBottom: 12,
          }}>
            Adicionar dívida
          </button>
        </div>
      )}

      {/* ===== DETAIL ===== */}
      {view === "detail" && selectedDebt && (() => {
        const d = debts.find(x => x.id === selectedDebt.id) || selectedDebt;
        const { rem, pct, monthly, total, paid, installmentsLeft } = debtCalc(d);
        const totalInst = parseInt(d.totalInstallments || 0);
        const paidInst = parseInt(d.paidInstallments || 0);
        const done = rem <= 0;
        const days = d.dueDay ? getDaysUntil(d.dueDay) : null;

        return (
          <div className="animate-up" style={{ padding: "28px 16px 0" }}>
            <button onClick={() => { setView("dashboard"); setSelectedDebt(null); }} style={{
              color: "#6366f1", fontSize: 14, fontWeight: 600, marginBottom: 20, display: "flex", alignItems: "center", gap: 4
            }}>
              ← Voltar
            </button>

            <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 20 }}>
              <div style={{
                width: 56, height: 56, borderRadius: 16, background: "#1a1a24",
                display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28,
              }}>{cat(d.category).emoji}</div>
              <div>
                <div style={{ fontFamily: "'Syne', sans-serif", fontSize: 22, fontWeight: 800 }}>{d.name}</div>
                <div style={{ fontSize: 13, color: "#666" }}>{cat(d.category).label}</div>
              </div>
            </div>

            {/* Progress ring-like card */}
            <div style={{
              background: done ? "linear-gradient(135deg,#22c55e22,#22c55e11)" : "linear-gradient(135deg,#6366f122,#8b5cf611)",
              border: `1.5px solid ${done ? "#22c55e44" : "#6366f144"}`,
              borderRadius: 20, padding: "20px 20px 16px", marginBottom: 16
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
                <div>
                  <div style={{ fontSize: 12, color: "#666" }}>RESTANTE</div>
                  <div style={{ fontFamily: "'Syne', sans-serif", fontSize: 30, fontWeight: 800, color: done ? "#22c55e" : "#f0f0f0" }}>
                    {formatBRL(rem)}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 12, color: "#666" }}>PAGO</div>
                  <div style={{ fontSize: 22, fontWeight: 700, color: "#22c55e" }}>{formatBRL(paid)}</div>
                </div>
              </div>
              <div style={{ background: "#2a2a35", borderRadius: 8, height: 10, overflow: "hidden", marginBottom: 6 }}>
                <div className="progress-fill" style={{
                  width: `${pct}%`, height: "100%", borderRadius: 8,
                  background: done ? "#22c55e" : "linear-gradient(90deg,#6366f1,#8b5cf6)"
                }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#666" }}>
                <span>{paidInst}/{totalInst} parcelas · {pct.toFixed(1)}% pago</span>
                <span>{formatBRL(total)} total</span>
              </div>
            </div>

            {/* Info grid */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
              {[
                { label: "Parcela mensal", value: formatBRL(monthly), icon: "📅" },
                { label: "Vencimento", value: d.dueDay ? `Dia ${d.dueDay}` : "—", icon: "🗓️" },
                { label: "Parcelas restantes", value: `${installmentsLeft} de ${totalInst}`, icon: "⏳" },
                { label: "Próx. vencimento", value: days !== null ? (days === 0 ? "Hoje!" : `em ${days} dias`) : "—", icon: "⚡", color: days !== null ? getUrgencyColor(days) : "#888" },
              ].map((item, i) => (
                <div key={i} style={{ background: "#1a1a24", borderRadius: 14, padding: "14px" }}>
                  <div style={{ fontSize: 18, marginBottom: 4 }}>{item.icon}</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: item.color || "#f0f0f0" }}>{item.value}</div>
                  <div style={{ fontSize: 11, color: "#666" }}>{item.label}</div>
                </div>
              ))}
            </div>

            {d.notes && (
              <div style={{ background: "#1a1a24", borderRadius: 14, padding: 14, marginBottom: 16 }}>
                <div style={{ fontSize: 12, color: "#666", marginBottom: 4 }}>OBSERVAÇÃO</div>
                <div style={{ fontSize: 14, color: "#ccc" }}>{d.notes}</div>
              </div>
            )}

            {!done && (
              <button className="pay-btn" onClick={() => payInstallment(d.id)} style={{
                width: "100%", padding: "16px 0", borderRadius: 14,
                background: "linear-gradient(135deg,#22c55e,#16a34a)",
                color: "#fff", fontSize: 17, fontWeight: 700,
                boxShadow: "0 8px 24px rgba(34,197,94,0.3)",
                marginBottom: 12,
              }}>
                ✓ Parcela {paidInst + 1}/{totalInst} — {formatBRL(monthly)}
              </button>
            )}

            {done && (
              <div style={{
                background: "#22c55e22", border: "1.5px solid #22c55e44", borderRadius: 14,
                padding: "16px", textAlign: "center", marginBottom: 12,
              }}>
                <div style={{ fontSize: 28 }}>🎉</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#22c55e" }}>Dívida quitada!</div>
                <div style={{ fontSize: 13, color: "#666" }}>Parabéns pela conquista!</div>
              </div>
            )}

            <button onClick={() => setConfirmDelete(d.id)} style={{
              width: "100%", padding: "14px 0", borderRadius: 14,
              background: "#1a1a24", border: "1.5px solid #2a2a35",
              color: "#ef4444", fontSize: 15, fontWeight: 600,
            }}>
              Remover dívida
            </button>
          </div>
        );
      })()}

      {/* ===== SETTINGS ===== */}
      {view === "settings" && (
        <div className="animate-up" style={{ padding: "28px 16px 0" }}>
          <div style={{ fontFamily: "'Syne', sans-serif", fontSize: 24, fontWeight: 800, marginBottom: 4 }}>
            Configurações
          </div>
          <div style={{ fontSize: 13, color: "#666", marginBottom: 28 }}>
            Gerencie seus dados e backups.
          </div>

          {/* Backup card */}
          <div style={{ background: "#1a1a24", borderRadius: 20, padding: 20, marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#888", letterSpacing: 1, marginBottom: 16 }}>
              💾 BACKUP DOS DADOS
            </div>
            <div style={{ fontSize: 14, color: "#aaa", marginBottom: 20, lineHeight: 1.6 }}>
              Exporte suas dívidas como arquivo <strong style={{color:"#f0f0f0"}}>.json</strong> para guardar no celular ou computador. Importe de volta quando precisar — em qualquer dispositivo.
            </div>

            <button onClick={exportData} style={{
              width: "100%", padding: "14px 0", borderRadius: 12,
              background: "linear-gradient(135deg,#6366f1,#8b5cf6)",
              color: "#fff", fontSize: 15, fontWeight: 700,
              marginBottom: 10,
              boxShadow: "0 6px 20px rgba(99,102,241,0.35)",
            }}>
              ⬇️ Exportar backup (.json)
            </button>

            <label style={{
              display: "block", width: "100%", padding: "14px 0", borderRadius: 12,
              background: "#2a2a35", border: "1.5px dashed #444",
              color: "#aaa", fontSize: 15, fontWeight: 700,
              textAlign: "center", cursor: "pointer",
            }}>
              ⬆️ Importar backup (.json)
              <input type="file" accept=".json" onChange={importData} style={{ display: "none" }} />
            </label>
          </div>

          {/* Vercel deploy instructions */}
          <div style={{ background: "#1a1a24", borderRadius: 20, padding: 20, marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#888", letterSpacing: 1, marginBottom: 12 }}>
              🚀 HOSPEDAR NO VERCEL (persistência real)
            </div>
            <div style={{ fontSize: 13, color: "#aaa", lineHeight: 1.8 }}>
              {[
                "1. Baixe o arquivo quita-ai.jsx desta conversa",
                "2. Crie um projeto Vite + React no seu computador",
                "3. Substitua o App.jsx pelo quita-ai.jsx",
                "4. Rode: npm install && npm run build",
                "5. Deploy no Vercel com: vercel --prod",
                "6. Pronto — funciona no celular com dados salvos!",
              ].map((step, i) => (
                <div key={i} style={{
                  padding: "8px 0",
                  borderBottom: i < 5 ? "1px solid #2a2a35" : "none",
                  color: i === 5 ? "#22c55e" : "#aaa",
                  fontWeight: i === 5 ? 700 : 400,
                }}>{step}</div>
              ))}
            </div>
          </div>

          {/* Stats */}
          <div style={{ background: "#1a1a24", borderRadius: 20, padding: 20, marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#888", letterSpacing: 1, marginBottom: 12 }}>
              📊 RESUMO
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {[
                { label: "Dívidas cadastradas", value: debts.length },
                { label: "Dívidas ativas", value: debts.filter(d => debtCalc(d).rem > 0).length },
                { label: "Dívidas quitadas", value: debts.filter(d => debtCalc(d).rem <= 0).length },
                { label: "Total restante", value: formatBRL(stats.totalDebt) },
              ].map((item, i) => (
                <div key={i} style={{ background: "#2a2a35", borderRadius: 12, padding: 12 }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: "#f0f0f0" }}>{item.value}</div>
                  <div style={{ fontSize: 11, color: "#666", marginTop: 2 }}>{item.label}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Danger zone */}
          {debts.length > 0 && (
            <div style={{ background: "#1a1a24", borderRadius: 20, padding: 20, border: "1px solid #ef444422" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#ef4444", letterSpacing: 1, marginBottom: 12 }}>
                ⚠️ ZONA DE PERIGO
              </div>
              <button onClick={() => setConfirmDelete("all")} style={{
                width: "100%", padding: "12px 0", borderRadius: 12,
                background: "#ef444415", border: "1.5px solid #ef444433",
                color: "#ef4444", fontSize: 14, fontWeight: 700,
              }}>
                Apagar todos os dados
              </button>
            </div>
          )}
        </div>
      )}

      {/* BOTTOM NAV */}
      <div style={{
        position: "fixed", bottom: 0, left: "50%", transform: "translateX(-50%)",
        width: "100%", maxWidth: 480,
        background: "#0f0f13", borderTop: "1px solid #1a1a24",
        padding: "12px 24px 24px",
        display: "flex", justifyContent: "space-between", alignItems: "center",
      }}>
        <button onClick={() => setView("dashboard")} style={{
          display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
          color: view === "dashboard" ? "#6366f1" : "#555", fontSize: 11, fontWeight: 600,
        }}>
          <span style={{ fontSize: 22 }}>📊</span>
          Painel
        </button>

        <button onClick={() => setView("add")} style={{
          width: 56, height: 56, borderRadius: "50%",
          background: "linear-gradient(135deg,#6366f1,#8b5cf6)",
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: 28, fontWeight: 700, color: "#fff",
          boxShadow: "0 8px 24px rgba(99,102,241,0.5)",
          transition: "transform 0.15s",
        }} onMouseDown={e => e.currentTarget.style.transform = "scale(0.93)"}
           onMouseUp={e => e.currentTarget.style.transform = "scale(1)"}>
          +
        </button>

        <button onClick={() => setView("settings")} style={{
          display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
          color: view === "settings" ? "#6366f1" : "#555", fontSize: 11, fontWeight: 600,
        }}>
          <span style={{ fontSize: 22 }}>⚙️</span>
          Dados
        </button>
      </div>
    </div>
  );
}
