"""Small desktop entry point; execution remains in the bounded demo runner."""
from datetime import datetime, timezone
import json
from pathlib import Path
import queue
import subprocess
import sys
import threading
import tempfile
import uuid
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = ('scripts/autonomous-demo.py', 'scripts/templates/autonomous-demo.html',
            'docs/demo-work-plan.json', 'tests/tracking_evaluation_fixtures.py',
            'edge/evaluation_run.py', 'edge/import_mot.py')
SCENARIOS = {
    'crossing': 'Objects crossing paths',
    'temporary-occlusion': 'Briefly missing observations',
    'disappearance-reappearance': 'Leaving and returning',
    'confidence-changes': 'Changing detection confidence',
}


def make_work_plan(scenarios=None, root=ROOT):
    """Translate named user choices into the existing bounded plan format."""
    plan = json.loads((root/'docs/demo-work-plan.json').read_text(encoding='utf-8'))
    names = plan['scenarios'] if scenarios is None else scenarios
    if (not isinstance(names, list) or not 1 <= len(names) <= len(SCENARIOS)
            or not all(isinstance(name, str) and name in SCENARIOS for name in names)
            or len(set(names)) != len(names)):
        raise ValueError('Select at least one tracking example. Use each known example only once.')
    plan['scenarios'] = list(names)
    return plan


def check_setup(root=ROOT):
    """Read-only check using the exact interpreter that will execute the work."""
    if sys.version_info < (3, 11):
        return False, 'Python 3.11 or newer is needed. Use the project Python environment.'
    missing = [name for name in REQUIRED if not (root/name).is_file()]
    if missing:
        return False, 'Use a full project checkout. Missing: '+', '.join(missing)
    try:
        result = subprocess.run([sys.executable, '-c', 'import numpy; print(numpy.__version__)'],
                                capture_output=True, text=True, timeout=15)
    except (OSError, subprocess.TimeoutExpired) as error:
        return False, 'The Python setup check could not finish: '+str(error)
    if result.returncode:
        return False, 'NumPy could not load in this Python environment. Follow docs/tracking-evaluation.md.\n'+result.stderr[-1500:]
    return True, 'Ready. Python and NumPy are available. No camera or model is required.'


def run_demo(parent, root=ROOT, scenarios=None):
    """Run the known work order in a unique folder and verify its saved outcome."""
    plan = make_work_plan(scenarios, root)
    output = Path(parent).absolute()/('demo-'+datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:8])
    # The executor copies this order into the output folder before executing it.
    # The temporary input is isolated from repository defaults and prior runs.
    with tempfile.TemporaryDirectory(prefix='dvr-work-order-') as tmp:
        plan_path = Path(tmp)/'work-plan.json'
        plan_path.write_text(json.dumps(plan, indent=2)+'\n', encoding='utf-8')
        args = [sys.executable, str(root/'scripts/autonomous-demo.py'), '--plan', str(plan_path), '--output', str(output)]
        try:
            result = subprocess.run(args, cwd=root, capture_output=True, text=True, timeout=900)
        except subprocess.TimeoutExpired as error:
            # TimeoutExpired may carry bytes even with text=True. Preserve the
            # executor's files and the location; never infer success from them.
            def captured(value):
                return value.decode('utf-8', errors='replace') if isinstance(value, bytes) else (value or '')
            log = (captured(error.stdout)+'\n'+captured(error.stderr))[-60000:]
            log += ('\nThe demo exceeded its 15-minute execution limit. Completion was not confirmed.\n'
                    'Keep this results folder for troubleshooting. Any report may be incomplete.\n'
                    'Check setup before starting a new run; retries use a new folder.')
            report = output/'Autonomous-DVR-Demo.html'
            return {'complete': False, 'report': report if report.is_file() else None,
                    'folder': output, 'log': log, 'exit_code': None, 'timed_out': True}
    log = (result.stdout+'\n'+result.stderr)[-64000:]
    report = output/'Autonomous-DVR-Demo.html'
    try:
        receipt = json.loads((output/'execution.json').read_text(encoding='utf-8'))
        complete = (result.returncode == 0 and receipt.get('schema') == 'intelligent-dvr.autonomous-demo-run.v1'
                    and receipt.get('status') == 'COMPLETED' and report.is_file())
    except (OSError, ValueError, AttributeError):
        complete = False
    return {'complete': complete, 'report': report if report.is_file() else None,
            'folder': output, 'log': log, 'exit_code': result.returncode}


def load_saved_run(folder):
    """Read a user-selected local run without executing or changing any files."""
    folder = Path(folder).absolute()
    receipt_path = folder/'execution.json'
    report = folder/'Autonomous-DVR-Demo.html'
    try:
        with receipt_path.open('rb') as stream:
            raw = stream.read(4*1024*1024+1)
    except OSError as error:
        raise ValueError('Choose the individual demo folder containing execution.json and Autonomous-DVR-Demo.html.') from error
    if len(raw) > 4*1024*1024:
        raise ValueError('This receipt is too large for the starter. Open its report directly for review.')
    try:
        receipt = json.loads(raw)
    except (ValueError, UnicodeError) as error:
        raise ValueError('The saved receipt cannot be read. Keep the original files and select another run.') from error
    if (not isinstance(receipt, dict) or receipt.get('schema') != 'intelligent-dvr.autonomous-demo-run.v1'
            or receipt.get('data_kind') != 'synthetic'):
        raise ValueError('This folder is not a supported generated demo run.')
    status = receipt.get('status')
    if status not in ('COMPLETED', 'FAILED'):
        raise ValueError('This run has no finished receipt yet. Wait for its running process to finish.')
    cases, steps = receipt.get('cases'), receipt.get('steps')
    if (not isinstance(cases, list) or len(cases) > 4 or not isinstance(steps, list)
            or len(steps) > 100 or not all(isinstance(s, dict) for s in steps)):
        raise ValueError('The saved run summary is incomplete. Inspect execution.json directly.')
    if not report.is_file():
        raise ValueError('The receipt exists, but the HTML report is missing. Restore it from your saved run copy.')
    if report.resolve().parent != folder.resolve():
        raise ValueError('Keep the report inside the selected run folder.')
    done = sum(s.get('status') == 'DONE' for s in steps)
    label = 'Completed run' if status == 'COMPLETED' else 'Stopped run — partial results'
    return {'report': report, 'folder': folder, 'status': status,
            'summary': f'{label}. {len(cases)} scored examples; {done} of {len(steps)} recorded steps completed.\n'
                       'Loaded from saved files. No new work was executed.\n'
                       f'Results folder: {folder}'}


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if args == ['--check']:
        ready, message = check_setup()
        print(message)
        return 0 if ready else 2
    if args:
        print('Use DVR-Demo.py to open the desktop starter, or DVR-Demo.py --check for a setup check.', file=sys.stderr)
        return 2
    try:
        import tkinter as tk
        from tkinter import filedialog, messagebox, ttk
    except ImportError:
        print('The desktop starter needs Tkinter. You can use the terminal guide instead:\n'
              'python3 scripts/autonomous-demo.py --guided --open', file=sys.stderr)
        return 2
    try:
        window = tk.Tk()
    except tk.TclError as error:
        print('A desktop window could not open: '+str(error)+'\nUse the terminal guide: '
              'python3 scripts/autonomous-demo.py --guided --open', file=sys.stderr)
        return 2
    window.title('Intelligent DVR · Guided practice')
    window.geometry('820x760')
    window.minsize(560, 650)
    window.configure(background='#071019')
    style = ttk.Style(window)
    style.theme_use('clam')
    style.configure('TFrame', background='#071019')
    style.configure('TLabel', background='#071019', foreground='#e7f5fa', font=('TkDefaultFont', 11))
    style.configure('Title.TLabel', font=('TkDefaultFont', 23, 'bold'), foreground='#61efd2')
    style.configure('TButton', padding=10)
    style.configure('TCheckbutton', background='#071019', foreground='#e7f5fa')
    frame = ttk.Frame(window, padding=16)
    frame.pack(fill='both', expand=True)
    ttk.Label(frame, text='From plan to results.', style='Title.TLabel').pack(anchor='w')
    ttk.Label(frame, text='1. Check setup   →   2. Run demo   →   3. Open results', wraplength=700).pack(anchor='w', pady=12)
    ttk.Label(frame, text='Choose generated tracking examples. The program runs the work, checks it, '
              'and creates an interactive report. Your cameras, recordings and settings are not changed.', wraplength=700).pack(anchor='w')
    status = tk.StringVar(value='Checking this Python environment…')
    ttk.Label(frame, textvariable=status, wraplength=700).pack(anchor='w', pady=16)
    progress = ttk.Progressbar(frame, mode='indeterminate')
    progress.pack(fill='x')
    choices = ttk.Frame(frame)
    choices.pack(fill='x', pady=8)
    selected = {name: tk.BooleanVar(value=True) for name in SCENARIOS}
    selection_text = tk.StringVar()
    selection_controls = []

    def update_selection():
        count = sum(value.get() for value in selected.values())
        selection_text.set(f'Planned: {count} examples, {2+4*count} steps including the stopping check.' if count else 'Select at least one example to run.')
        run_button.configure(state='normal' if count and state['ready'] and not state['busy'] else 'disabled')

    def preset(quick):
        for name, value in selected.items():
            value.set(not quick or name == 'crossing')
        update_selection()

    for index, (name, label) in enumerate(SCENARIOS.items()):
        control = ttk.Checkbutton(choices, text=label, variable=selected[name], command=update_selection)
        control.grid(row=index//2, column=index%2, sticky='w', padx=(0, 12), pady=3)
        selection_controls.append(control)
    for index, (label, quick) in enumerate((('Quick check', True), ('Select all', False))):
        control = ttk.Button(choices, text=label, command=lambda quick=quick: preset(quick))
        control.grid(row=2, column=index, sticky='ew', padx=(0, 12), pady=3)
        selection_controls.append(control)
    ttk.Label(frame, textvariable=selection_text, wraplength=700).pack(anchor='w')
    parent = tk.StringVar(value=str(ROOT/'qa-local'))
    ttk.Label(frame, text='Save each run in a new folder inside:', wraplength=700).pack(anchor='w', pady=(16, 0))
    entry = ttk.Entry(frame, textvariable=parent, state='readonly')
    entry.pack(fill='x', pady=6)
    buttons = ttk.Frame(frame)
    buttons.pack(fill='x', pady=12)
    messages = queue.Queue()
    state = {'busy': False, 'ready': False, 'report': None}
    log = tk.Text(frame, height=6, wrap='word', background='#101e2b', foreground='#d5e9f1',
                  insertbackground='#61efd2', relief='flat', padx=10, pady=10, state='disabled')
    log.pack(fill='both', expand=True)
    ttk.Label(frame, text='Generated observations only. This demonstrates execution, not real-camera accuracy.', wraplength=700).pack(anchor='w', pady=(10, 0))

    def show_log(text):
        log.configure(state='normal')
        log.delete('1.0', 'end')
        log.insert('end', text)
        log.configure(state='disabled')

    def choose_folder():
        chosen = filedialog.askdirectory(parent=window, title='Choose where new demo folders will be saved', initialdir=parent.get())
        if chosen:
            parent.set(chosen)

    def open_results():
        report = state['report']
        if report is None or not report.is_file():
            status.set('The report is no longer at its saved path. Run the demo again to create a new result.')
            return
        try:
            opened = webbrowser.open(report.as_uri())
        except (OSError, webbrowser.Error):
            opened = False
        if not opened:
            messagebox.showinfo('Open the saved report', 'Open this file in your browser:\n'+str(report), parent=window)

    def choose_saved_run():
        chosen = filedialog.askdirectory(parent=window, title='Choose a saved demo run folder', initialdir=parent.get())
        if not chosen:
            return
        try:
            saved = load_saved_run(chosen)
        except (OSError, ValueError) as error:
            messagebox.showinfo('Saved run needs attention', str(error), parent=window)
            return
        state['report'] = saved['report']
        status.set('Saved '+('completed' if saved['status'] == 'COMPLETED' else 'stopped')+' run loaded. Select Open results to view it.')
        show_log(saved['summary'])
        open_button.configure(state='normal')

    def start(kind):
        if state['busy']:
            return
        if kind == 'run' and not state['ready']:
            return
        names = [name for name, value in selected.items() if value.get()]
        if kind == 'run' and not names:
            status.set('Select at least one example before running the work.')
            return
        state['busy'] = True
        status.set('Checking setup…' if kind == 'check' else 'Running the work. Results will appear here when it finishes.')
        for button in (check_button, run_button, folder_button, open_button, saved_button):
            button.configure(state='disabled')
        for control in selection_controls:
            control.configure(state='disabled')
        progress.start(12)
        destination = parent.get()
        def worker():
            try:
                result = check_setup() if kind == 'check' else run_demo(destination, scenarios=names)
                messages.put((kind, result, None))
            except Exception as error:
                messages.put((kind, None, str(error)))
        threading.Thread(target=worker, daemon=True).start()

    check_button = ttk.Button(buttons, text='Check setup', command=lambda: start('check'))
    run_button = ttk.Button(buttons, text='Run demo', command=lambda: start('run'), state='disabled')
    open_button = ttk.Button(buttons, text='Open results', command=open_results, state='disabled')
    folder_button = ttk.Button(buttons, text='Choose folder', command=choose_folder)
    saved_button = ttk.Button(buttons, text='Open saved run', command=choose_saved_run)
    for index, button in enumerate((check_button, run_button, open_button, folder_button, saved_button)):
        button.grid(row=index//2, column=index%2, sticky='ew', padx=(0, 8), pady=4)
    buttons.columnconfigure(0, weight=1)
    buttons.columnconfigure(1, weight=1)
    def resize(event):
        for widget in frame.winfo_children():
            if isinstance(widget, ttk.Label):
                widget.configure(wraplength=max(200, event.width-48))
    frame.bind('<Configure>', resize)

    def poll():
        try:
            kind, result, error = messages.get_nowait()
        except queue.Empty:
            window.after(100, poll)
            return
        state['busy'] = False
        progress.stop()
        if error:
            if kind == 'check':
                state['ready'] = False
            if kind == 'run':
                state['report'] = None
            status.set('The operation could not finish. See the details below, then check setup again.')
            show_log(error)
        elif kind == 'check':
            state['ready'], text = result
            status.set(text.split('\n')[0])
            show_log(text+'\n\nPython: '+sys.executable+'\nSetup guide: '+str(ROOT/'docs/tracking-evaluation.md'))
        else:
            state['report'] = result['report']
            status.set('Time limit reached. Completion was not confirmed; see the results folder below.' if result.get('timed_out') else
                       'Finished. Select Open results to explore your report.' if result['complete'] else
                       ('Work stopped early. Open results for details.' if result['report'] else 'Work stopped before a report was created. Read the details below.'))
            show_log('Results folder: '+str(result['folder'])+'\n\n'+result['log'])
        check_button.configure(state='normal')
        folder_button.configure(state='normal')
        saved_button.configure(state='normal')
        for control in selection_controls:
            control.configure(state='normal')
        update_selection()
        open_button.configure(state='normal' if state['report'] else 'disabled')
        window.after(100, poll)

    def close():
        if state['busy']:
            messagebox.showinfo('Work in progress', 'Wait for this bounded operation to finish before closing. No new work will start automatically.', parent=window)
        else:
            window.destroy()
    window.protocol('WM_DELETE_WINDOW', close)
    update_selection()
    window.after(100, poll)
    start('check')
    window.mainloop()
    return 0
