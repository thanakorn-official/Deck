; Until 2.1.0 the program was called "NOAH Deck". Its place in Windows' list keeps that name, so that an update
; replaces what is there and NOAH finds it. All that people see says "Deck".
!define KEPT "NOAH Deck"

!macro NSIS_HOOK_PREINSTALL
  !undef UNINSTKEY
  !define UNINSTKEY "${WINDOWSUNINSTKEY}\${KEPT}"
  ${If} ${FileExists} "$SMPROGRAMS\${KEPT}.lnk"
    Delete "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    Rename "$SMPROGRAMS\${KEPT}.lnk" "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  ${EndIf}
  ${If} ${FileExists} "$DESKTOP\${KEPT}.lnk"
    Delete "$DESKTOP\${PRODUCTNAME}.lnk"
    Rename "$DESKTOP\${KEPT}.lnk" "$DESKTOP\${PRODUCTNAME}.lnk"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${KEPT}"
  ${EndIf}
!macroend
