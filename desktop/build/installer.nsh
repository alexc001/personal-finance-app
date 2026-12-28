; Personal Finance uninstaller (AwqsDevelopment).
; Uninstalling always removes the app itself and its shortcuts. This adds two questions:
;   1. Delete the user's data (accounts, balances, settings) in %APPDATA%\Personal Finance?
;   2. If so, also delete the automatic backups in Documents\Personal Finance\Backups?
; Both default to No. Files the user exported or saved elsewhere are never touched.
; Installing a newer version over an older one runs this uninstaller silently: then nothing is asked
; and nothing is deleted, so updates never lose data.

!macro customUnInstall
  ${ifNot} ${isUpdated}
    IfSilent pf_done
    SetShellVarContext current

    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
      "Do you also want to delete the information you saved in the Personal Finance app?$\r$\n$\r$\nThis deletes only the app's own data: the accounts, balances, bills and settings you entered in Personal Finance. It can't be undone.$\r$\n$\r$\nNothing else on your computer is touched. Your documents, bank statements, photos and any files you exported from the app stay where they are.$\r$\n$\r$\nChoose No to keep the app's data, so it's all still there if you install Personal Finance again." \
      /SD IDNO IDNO pf_done
    RMDir /r "$APPDATA\Personal Finance"

    IfFileExists "$DOCUMENTS\Personal Finance\Backups\*.*" 0 pf_done
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
      "Also delete the app's automatic backups?$\r$\n$\r$\nThese are the backup copies Personal Finance made by itself, in Documents\Personal Finance\Backups. Nothing else in your Documents folder is touched.$\r$\n$\r$\nChoose No to keep them as a safety copy you can restore later." \
      /SD IDNO IDNO pf_done
    RMDir /r "$DOCUMENTS\Personal Finance\Backups"
    ; Removes the "Personal Finance" folder only if nothing else is in it.
    RMDir "$DOCUMENTS\Personal Finance"

    pf_done:
  ${endIf}
!macroend
