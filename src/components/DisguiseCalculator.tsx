import React, { useEffect, useState } from 'react';
import { Calculator, Plus, Trash2, Lock } from 'lucide-react';
import { useRecovery } from '../context/RecoveryContext.tsx';

interface ExpenseEntry {
  id: string;
  label: string;
  amount: number;
  time: string;
}

const INITIAL_EXPENSES: ExpenseEntry[] = [
  { id: 'ex-1', label: 'Milk & Bread', amount: 85, time: '08:15 AM' },
  { id: 'ex-2', label: 'Auto Rickshaw', amount: 60, time: '09:30 AM' },
  { id: 'ex-3', label: 'Vegetables', amount: 140, time: '01:10 PM' },
];

const KEY_LABELS: Record<string, string> = {
  C: 'Clear calculator',
  '÷': 'Divide',
  '×': 'Multiply',
  '⌫': 'Backspace',
  '-': 'Subtract',
  '+': 'Add',
  '=': 'Equals',
  '.': 'Decimal point',
};

export const DisguiseCalculator: React.FC = () => {
  const { disguiseActive, exitDisguise, preferences } = useRecovery();
  const [display, setDisplay] = useState('0');
  const [pendingOp, setPendingOp] = useState<string | null>(null);
  const [storedVal, setStoredVal] = useState<number | null>(null);
  const [resetNext, setResetNext] = useState(false);

  const [expenses, setExpenses] = useState<ExpenseEntry[]>(INITIAL_EXPENSES);
  const [itemLabel, setItemLabel] = useState('');
  const [itemAmount, setItemAmount] = useState('');
  const [tapCount, setTapCount] = useState(0);

  // Reset calculator & tap state cleanly on every enter/exit cycle
  useEffect(() => {
    setTapCount(0);
    setItemLabel('');
    setItemAmount('');
    if (!disguiseActive) {
      setDisplay('0');
      setStoredVal(null);
      setPendingOp(null);
      setResetNext(false);
    }
  }, [disguiseActive]);

  const pressDigit = (d: string) => {
    if (resetNext || display === '0') {
      setDisplay(d === '.' ? '0.' : d);
      setResetNext(false);
    } else {
      if (d === '.' && display.includes('.')) return;
      setDisplay((prev) => (prev.length < 12 ? prev + d : prev));
    }
  };

  const applyOp = (op: string) => {
    const current = parseFloat(display) || 0;
    if (storedVal !== null && pendingOp && !resetNext) {
      let res = storedVal;
      if (pendingOp === '+') res = storedVal + current;
      if (pendingOp === '-') res = storedVal - current;
      if (pendingOp === '×') res = storedVal * current;
      if (pendingOp === '÷') res = current !== 0 ? storedVal / current : 0;
      const formatted = Number.isInteger(res) ? String(res) : res.toFixed(2);
      setDisplay(formatted);
      setStoredVal(res);
    } else {
      setStoredVal(current);
    }
    setPendingOp(op);
    setResetNext(true);
  };

  const pressEquals = () => {
    if (storedVal === null || !pendingOp) return;
    const current = parseFloat(display) || 0;
    let res = storedVal;
    if (pendingOp === '+') res = storedVal + current;
    if (pendingOp === '-') res = storedVal - current;
    if (pendingOp === '×') res = storedVal * current;
    if (pendingOp === '÷') res = current !== 0 ? storedVal / current : 0;
    setDisplay(Number.isInteger(res) ? String(res) : res.toFixed(2));
    setStoredVal(null);
    setPendingOp(null);
    setResetNext(true);
  };

  const clearCalc = () => {
    setDisplay('0');
    setStoredVal(null);
    setPendingOp(null);
    setResetNext(false);
  };

  useEffect(() => {
    if (!disguiseActive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (/^[0-9.]$/.test(event.key)) {
        event.preventDefault();
        pressDigit(event.key);
      } else if (event.key === '+' || event.key === '-') {
        event.preventDefault();
        applyOp(event.key);
      } else if (event.key === '*') {
        event.preventDefault();
        applyOp('×');
      } else if (event.key === '/') {
        event.preventDefault();
        applyOp('÷');
      } else if (event.key === 'Enter' || event.key === '=') {
        event.preventDefault();
        pressEquals();
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        setDisplay((prev) => (prev.length > 1 ? prev.slice(0, -1) : '0'));
      } else if (event.key === 'Escape' || event.key.toLowerCase() === 'c') {
        event.preventDefault();
        clearCalc();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!disguiseActive) return null;

  const addExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(itemAmount);
    if (!itemLabel.trim() || isNaN(amt) || amt <= 0) return;
    setExpenses((prev) => [
      {
        id: `ex-${Date.now()}`,
        label: itemLabel.trim(),
        amount: amt,
        time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      },
      ...prev,
    ]);
    setItemLabel('');
    setItemAmount('');
  };

  const totalSpent = expenses.reduce((sum, item) => sum + item.amount, 0);

  const handleTitleTap = () => {
    const next = tapCount + 1;
    if (next >= 3) {
      setTapCount(0);
      exitDisguise();
    } else {
      setTapCount(next);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#F7F8FA] dark:bg-slate-950 text-[#1E293B] dark:text-slate-100 overflow-y-auto transition-colors duration-150">
      <header className="sticky top-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <button
            type="button"
            onClick={handleTitleTap}
            aria-label={`${preferences.disguiseTitle || 'Daily Khata'} — Quick Calculator and Household Expenses`}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-center" aria-hidden="true">
              <Calculator className="w-5 h-5" />
            </div>
            <div>
              <div className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight">
                {preferences.disguiseTitle || 'Daily Khata'}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400">Quick Calculator & Household Expenses</div>
            </div>
          </button>

          <button
            type="button"
            onClick={exitDisguise}
            title="Return to protected app"
            aria-label={preferences.pinHash ? 'PIN unlock protected app' : 'Unlock protected app'}
            className="min-h-[40px] px-3 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors"
          >
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{preferences.pinHash ? 'PIN Unlock' : 'Unlock'}</span>
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
        <section aria-label="Calculator" className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div
            role="status"
            aria-live="polite"
            aria-label={`Calculator display: ${display}`}
            className="rounded-xl bg-slate-100 dark:bg-slate-800 px-4 py-5 text-right mb-4"
          >
            <div className="text-xs text-slate-600 dark:text-slate-400 h-4 font-mono-tabular">
              {storedVal !== null && pendingOp ? `${storedVal} ${pendingOp}` : ''}
            </div>
            <div className="text-3xl font-bold text-slate-900 dark:text-slate-50 font-mono-tabular truncate">
              {display}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2.5">
            {['C', '÷', '×', '⌫', '7', '8', '9', '-', '4', '5', '6', '+', '1', '2', '3', '=', '0', '.'].map(
              (key) => {
                const isOp = ['÷', '×', '-', '+', '='].includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-label={KEY_LABELS[key] || key}
                    onClick={() => {
                      if (key === 'C') clearCalc();
                      else if (key === '⌫') setDisplay((prev) => (prev.length > 1 ? prev.slice(0, -1) : '0'));
                      else if (key === '=') pressEquals();
                      else if (['+', '-', '×', '÷'].includes(key)) applyOp(key);
                      else pressDigit(key);
                    }}
                    className={`min-h-[52px] rounded-xl text-lg font-semibold transition-colors active:scale-[0.98] ${
                      key === '0' ? 'col-span-2' : ''
                    } ${
                      key === '='
                        ? 'bg-slate-900 dark:bg-teal-600 text-white hover:bg-slate-800 dark:hover:bg-teal-500'
                        : isOp
                        ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-600'
                        : 'bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {key}
                  </button>
                );
              }
            )}
          </div>
        </section>

        <section aria-labelledby="disguise-expenses-heading" className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col">
          <div className="flex items-baseline justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 id="disguise-expenses-heading" className="text-base font-bold text-slate-900 dark:text-slate-100">
              Today’s Expenses
            </h2>
            <span className="text-lg font-bold text-slate-900 dark:text-slate-100 font-mono-tabular">
              ₹{totalSpent.toFixed(0)}
            </span>
          </div>

          <form onSubmit={addExpense} className="mt-4 flex gap-2">
            <input
              type="text"
              aria-label="Expense item description"
              value={itemLabel}
              onChange={(e) => setItemLabel(e.target.value)}
              placeholder="Item (e.g. Groceries)"
              className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
            />
            <input
              type="number"
              aria-label="Expense amount in rupees"
              value={itemAmount}
              onChange={(e) => setItemAmount(e.target.value)}
              placeholder="₹"
              className="w-24 min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
            />
            <button
              type="submit"
              aria-label="Add expense"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900 dark:bg-teal-600 text-white flex items-center justify-center hover:bg-slate-800 dark:hover:bg-teal-500"
            >
              <Plus className="w-5 h-5" aria-hidden="true" />
            </button>
          </form>

          <ul className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 flex-1">
            {expenses.map((ex) => (
              <li key={ex.id} className="py-3 flex items-center justify-between gap-2 text-sm">
                <div>
                  <div className="font-medium text-slate-800 dark:text-slate-100">{ex.label}</div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono-tabular">{ex.time}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">₹{ex.amount}</span>
                  <button
                    type="button"
                    onClick={() => setExpenses((prev) => prev.filter((item) => item.id !== ex.id))}
                    aria-label={`Remove expense ${ex.label}`}
                    className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
};
