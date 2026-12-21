"""Start the local Marksm editor using the system Python and Node.js."""
import os
from pathlib import Path
import queue
import shutil
import subprocess
import threading
import time
import tkinter as tk
from tkinter import messagebox, scrolledtext
import urllib.error
import urllib.request
import webbrowser


ROOT = Path(__file__).resolve().parent
URL = 'http://127.0.0.1:8787'


class Launcher:
    def __init__(self, window):
        self.window = window
        self.events = queue.Queue()
        self.process = None
        self.closing = False
        self.busy = False
        window.title('MarkadeHub Marksm')
        window.geometry('620x400')
        window.protocol('WM_DELETE_WINDOW', self.close)
        tk.Label(window, text='MarkadeHub Marksm', font=('Segoe UI', 19, 'bold')).pack(pady=(16, 4))
        self.status = tk.StringVar(value='Ready to start the browser editor')
        tk.Label(window, textvariable=self.status).pack()
        self.start = tk.Button(window, text='Start Marksm', command=self.begin, width=22)
        self.start.pack(pady=12)
        self.log = scrolledtext.ScrolledText(window, height=13, state='disabled', wrap='word')
        self.log.pack(fill='both', expand=True, padx=14, pady=(0, 14))
        window.after(100, self.poll)

    def emit(self, kind, value):
        self.events.put((kind, value))

    def poll(self):
        try:
            while True:
                kind, value = self.events.get_nowait()
                if kind == 'log':
                    self.log.configure(state='normal')
                    self.log.insert('end', value + '\n')
                    self.log.see('end')
                    self.log.configure(state='disabled')
                elif kind == 'status':
                    self.status.set(value)
                elif kind == 'error':
                    messagebox.showerror('Marksm', value, parent=self.window)
                elif kind == 'done':
                    self.busy = False
                    self.start.configure(state='normal')
        except queue.Empty:
            pass
        if not self.closing:
            self.window.after(100, self.poll)

    def begin(self):
        if self.busy:
            return
        node = shutil.which('node')
        npm = shutil.which('npm.cmd' if os.name == 'nt' else 'npm')
        if not node or not npm:
            messagebox.showerror('Marksm', 'Install Node.js 20 or newer with npm, then reopen this launcher.', parent=self.window)
            return
        setup = not all((ROOT / name).exists() for name in ('node_modules/express', 'engines/manifest.json', 'dist/index.html'))
        if setup and not messagebox.askyesno('First setup', 'Marksm needs to install its dependencies and download video tools. This may take several minutes and use substantial disk space. Continue?', parent=self.window):
            return
        self.busy = True
        self.start.configure(state='disabled')
        threading.Thread(target=self.run, args=(node, npm, setup), daemon=True).start()

    def healthy(self):
        try:
            with urllib.request.urlopen(URL + '/api/health', timeout=1) as response:
                return response.status == 200
        except (OSError, urllib.error.URLError):
            return False

    def run_command(self, command):
        self.emit('log', 'Starting ' + ' '.join(command[1:]))
        self.process = subprocess.Popen(command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                        text=True, encoding='utf-8', errors='replace')
        for line in self.process.stdout:
            self.emit('log', line.rstrip())
        code = self.process.wait()
        self.process = None
        if code:
            raise RuntimeError('Setup failed. See the log for details.')

    def run(self, node, npm, setup):
        try:
            if self.healthy():
                webbrowser.open(URL)
                self.emit('status', 'An existing Marksm session is open')
                return
            if setup:
                self.emit('status', 'Preparing Marksm')
                for args in (['install'], ['run', 'setup'], ['run', 'build']):
                    if self.closing:
                        return
                    self.run_command([npm, *args])
            if self.closing:
                return
            env = os.environ.copy()
            env.update(HOST='127.0.0.1', PORT='8787')
            self.process = subprocess.Popen([node, 'server/index.js'], cwd=ROOT, env=env,
                                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                            text=True, encoding='utf-8', errors='replace')
            server = self.process
            for _ in range(60):
                if self.closing or server.poll() is not None:
                    raise RuntimeError('The local server stopped before it was ready.')
                if self.healthy():
                    self.emit('status', 'Running at ' + URL + ' · close this window to stop')
                    webbrowser.open(URL)
                    break
                time.sleep(1)
            else:
                server.terminate()
                raise RuntimeError('The local server did not respond.')
            for line in server.stdout:
                self.emit('log', line.rstrip())
            server.wait()
            self.process = None
            self.emit('status', 'Stopped')
        except (OSError, RuntimeError) as error:
            if not self.closing:
                self.emit('status', 'Could not start Marksm')
                self.emit('error', str(error))
        finally:
            self.emit('done', '')

    def close(self):
        if self.busy and not messagebox.askyesno('Close Marksm', 'Stop the current Marksm session or setup?', parent=self.window):
            return
        self.closing = True
        if self.process and self.process.poll() is None:
            self.process.terminate()
        self.window.destroy()


if __name__ == '__main__':
    root = tk.Tk()
    Launcher(root)
    root.mainloop()
