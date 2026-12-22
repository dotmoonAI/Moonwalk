// A small window for the tests to work in. A program of its own: one that runs inside PowerShell counts as a command window.
using System;
using System.Windows.Forms;

static class Program {
    [STAThread]
    static void Main() {
        var name = new TextBox { AccessibleName = "Name", Left = 20, Top = 20, Width = 200 };
        var pin = new TextBox { AccessibleName = "Pin", Left = 20, Top = 60, Width = 200, UseSystemPasswordChar = true, Text = "hunter2" };
        var tick = new CheckBox { Text = "Loud", Left = 20, Top = 100 };
        var go = new Button { Text = "Greet", Left = 20, Top = 140 };
        var said = new Label { Text = "waiting", Left = 20, Top = 190, Width = 300 };
        go.Click += delegate { said.Text = "Hello " + name.Text + " " + tick.Checked; };
        var form = new Form { Text = "Moonwalk test", Width = 420, Height = 300, TopMost = true };
        form.Controls.AddRange(new Control[] { name, pin, tick, go, said });
        // Windows only lets a window come forward right after a key.
        form.Shown += delegate { SendKeys.SendWait("%"); form.Activate(); name.Focus(); };
        Application.Run(form);
    }
}
