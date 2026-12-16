' Inicia o agente do Planner em segundo plano, sem janela.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
here = fso.GetParentFolderName(WScript.ScriptFullName)
root = fso.GetParentFolderName(here)
sh.CurrentDirectory = root
sh.Run "cmd /c node agent\agent.js > agent\agent.log 2>&1", 0, False
