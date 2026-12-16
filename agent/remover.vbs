' Remove o atalho de inicializacao e encerra o agente em execucao.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
p = sh.SpecialFolders("Startup") & "\Agente do Planner.lnk"
If fso.FileExists(p) Then fso.DeleteFile p
Set procs = GetObject("winmgmts:").ExecQuery("Select * from Win32_Process Where Name = 'node.exe'")
For Each pr In procs
  If Not IsNull(pr.CommandLine) Then
    If InStr(LCase(pr.CommandLine), "agent.js") > 0 Then pr.Terminate()
  End If
Next
MsgBox "Pronto. O agente nao inicia mais com o Windows e foi encerrado.", 64, "Planner"
