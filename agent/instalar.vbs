' Cria o atalho na pasta Inicializar do Windows e inicia o agente agora.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
root = fso.GetParentFolderName(here)
Set lnk = sh.CreateShortcut(sh.SpecialFolders("Startup") & "\Agente do Planner.lnk")
lnk.TargetPath = "wscript.exe"
lnk.Arguments = """" & here & "\iniciar-oculto.vbs"""
lnk.WorkingDirectory = root
lnk.WindowStyle = 7
lnk.Description = "Agente do Planner (CPU, RAM, GPU)"
lnk.Save
sh.Run "wscript.exe """ & here & "\iniciar-oculto.vbs""", 0, False
MsgBox "Pronto! O agente do Planner agora inicia sozinho com o Windows (sem janela)." & vbCrLf & vbCrLf & "Ele ja esta rodando. Abra o app e veja Seu PC." & vbCrLf & "Se mover esta pasta, rode este instalador de novo.", 64, "Planner"
