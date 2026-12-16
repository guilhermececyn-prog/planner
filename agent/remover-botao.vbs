' Remove o botao de iniciar o agente e encerra o agente em execucao.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
On Error Resume Next
sh.RegDelete "HKCU\Software\Classes\planner-agente\shell\open\command\"
sh.RegDelete "HKCU\Software\Classes\planner-agente\shell\open\"
sh.RegDelete "HKCU\Software\Classes\planner-agente\shell\"
sh.RegDelete "HKCU\Software\Classes\planner-agente\URL Protocol"
sh.RegDelete "HKCU\Software\Classes\planner-agente\"
p = sh.SpecialFolders("Startup") & "\Agente do Planner.lnk"
If fso.FileExists(p) Then fso.DeleteFile p
Set procs = GetObject("winmgmts:").ExecQuery("Select * from Win32_Process Where Name = node.exe")
For Each pr In procs
  If Not IsNull(pr.CommandLine) Then
    If InStr(LCase(pr.CommandLine), "agent.js") > 0 Then pr.Terminate()
  End If
Next
MsgBox "Pronto. O botao foi removido e o agente encerrado.", 64, "Planner"
