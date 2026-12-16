' Registra o protocolo planner-agente:// para o botao 'Iniciar agente' do app e desliga o inicio automatico antigo.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
sh.RegWrite "HKCU\Software\Classes\planner-agente\", "URL:Planner Agente", "REG_SZ"
sh.RegWrite "HKCU\Software\Classes\planner-agente\URL Protocol", "", "REG_SZ"
sh.RegWrite "HKCU\Software\Classes\planner-agente\shell\open\command\", "wscript.exe """ & here & "\iniciar-oculto.vbs"" ""%1""", "REG_SZ"
p = sh.SpecialFolders("Startup") & "\Agente do Planner.lnk"
If fso.FileExists(p) Then fso.DeleteFile p
sh.Run "wscript.exe """ & here & "\iniciar-oculto.vbs""", 0, False
MsgBox "Pronto! Agora o botao Iniciar agente do app liga o agente no PC." & vbCrLf & vbCrLf & "O agente nao inicia mais sozinho com o Windows. Na primeira vez o navegador pergunta se pode abrir o Planner Agente: marque para sempre permitir." & vbCrLf & "Se mover esta pasta, rode este instalador de novo.", 64, "Planner"
