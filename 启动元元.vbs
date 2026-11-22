' Launch the Yuanyuan desktop pet without a console window
Dim fso, sh, appDir, exePath
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

appDir = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = appDir & "\node_modules\electron\dist\electron.exe"

If Not fso.FileExists(exePath) Then
  MsgBox "Electron not found. Run ""npm install"" in this folder first.", 48, "Yuanyuan"
  WScript.Quit 1
End If

sh.Run """" & exePath & """ """ & appDir & """", 0, False
