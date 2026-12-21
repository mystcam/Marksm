using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;

internal static class MarksmInstaller
{
    [STAThread]
    private static int Main()
    {
        string work = Path.Combine(Path.GetTempPath(), "markadehub-install-" + Guid.NewGuid().ToString("N"));
        try
        {
            Directory.CreateDirectory(work);
            using (Stream package = Assembly.GetExecutingAssembly().GetManifestResourceStream("Marksm.package.zip"))
            {
                if (package == null) throw new InvalidOperationException("The Marksm installation package is missing.");
                using (ZipArchive archive = new ZipArchive(package, ZipArchiveMode.Read))
                    archive.ExtractToDirectory(work);
            }

            string installer = Path.Combine(work, "marksm", "installer.ps1");
            if (!File.Exists(installer)) throw new InvalidOperationException("This installer package is incomplete.");
            ProcessStartInfo start = new ProcessStartInfo("powershell.exe",
                "-NoLogo -NoProfile -ExecutionPolicy Bypass -File \"" + installer + "\"");
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            using (Process process = Process.Start(start))
            {
                process.WaitForExit();
                return process.ExitCode;
            }
        }
        catch (Exception error)
        {
            MessageBox.Show("Marksm could not be installed.\r\n\r\n" + error.Message,
                "MarkadeHub Marksm Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        finally
        {
            try { if (Directory.Exists(work)) Directory.Delete(work, true); } catch { }
        }
    }
}
