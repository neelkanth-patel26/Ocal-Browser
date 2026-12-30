; ============================================================
;  Ocal Browser - Inno Setup 6 Installer
;  Version  : 10.1.35
;  Builder  : Gaming Network Studio
;  Compiler : Inno Setup 6
; ============================================================

[Setup]
AppId={{E482C748-0C05-4BE7-B15E-D2C2AEB8718E}
AppName=Ocal Browser
AppVersion=10.1.35
AppVerName=Ocal Browser 10.1.35
AppPublisher=Gaming Network Studio
AppPublisherURL=https://github.com/neelkanth-patel26/Ocal-Browser
AppSupportURL=https://github.com/neelkanth-patel26/Ocal-Browser/issues
AppUpdatesURL=https://github.com/neelkanth-patel26/Ocal-Browser/releases
AppCopyright=Copyright (C) 2026 Gaming Network Studio
DefaultDirName={autopf}\Ocal
DefaultGroupName=Ocal
OutputDir=dist-inno
OutputBaseFilename=Ocal-10.1.35-Setup
SetupIconFile=icon.ico
Compression=lzma2/ultra64
LZMAUseSeparateProcess=yes
SolidCompression=yes
DiskSpanning=no
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=commandline
ArchitecturesAllowed=x64compatible x64
ArchitecturesInstallIn64BitMode=x64compatible x64
LicenseFile=license.rtf
MinVersion=10.0.17763
UninstallDisplayIcon={app}\icon.ico
UninstallDisplayName=Ocal Browser
VersionInfoVersion=10.1.35.0
VersionInfoCompany=Gaming Network Studio
VersionInfoDescription=Ocal Browser Installer
VersionInfoProductName=Ocal Browser
VersionInfoProductVersion=10.1.35
WizardStyle=modern
DisableWelcomePage=no
WizardResizable=no
ShowLanguageDialog=no
CloseApplications=no
RestartIfNeededByRun=no
UsedUserAreasWarning=no

; ── Detailed Catalog / Component Selection ──────────────────────────
[Types]
Name: "full";    Description: "Full Installation (Recommended - Complete Feature Set)"
Name: "compact"; Description: "Compact Installation (Core Browser Runtime only)"
Name: "custom";  Description: "Custom Installation (Choose individual features)"; Flags: iscustom

[Components]
Name: "core";        Description: "Ocal Browser Core Engine (High-Performance Web, AI Studio & Multitasking Runtime)"; Types: full compact custom; Flags: fixed
Name: "ocalconnect"; Description: "Ocal Connect Local Mobile Sync Bridge (Zero-cloud LAN peer-to-peer sync)";           Types: full custom
Name: "pdfviewer";   Description: "Built-in Native PDF Viewer (Document file association for .pdf files)";             Types: full custom
Name: "webshield";   Description: "Ocal Shield Protection & Anti-Tracker Filters";                                     Types: full custom
Name: "cwsbridge";   Description: "Chrome Web Store Universal Extension Bridge";                                       Types: full custom

[Tasks]
Name: "desktopicon";   Description: "{cm:CreateDesktopIcon}";               GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "quicklaunch";   Description: "Pin to Taskbar on first launch";       GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "setdefault";    Description: "Set Ocal as default browser";          GroupDescription: "Browser Defaults";     Flags: unchecked

[CustomMessages]
InstallingCore=Installing Ocal Browser core engine and components...
InstallingPDF=Registering native PDF document viewer...
InstallingSync=Configuring Ocal Connect local sync bridge...

LaunchAfterInstall=Launch Ocal Browser now
ReleaseNotes=View release notes

; ── File Catalog ────────────────────────────────────────────
[InstallDelete]
Type: files; Name: "{app}\ocal.exe"

[Files]
; Core executable
Source: "dist-builder\win-unpacked\Ocal Browser.exe"; DestDir: "{app}"; Flags: ignoreversion; Components: core
; All supporting Electron runtime files
Source: "dist-builder\win-unpacked\*"; DestDir: "{app}"; Excludes: "Ocal Browser.exe,LICENSE.electron.txt,LICENSES.chromium.html"; Flags: ignoreversion recursesubdirs createallsubdirs; Components: core

; Icons & Graphics
Source: "pdf-icon.ico"; DestDir: "{app}"; Flags: ignoreversion; Components: pdfviewer
Source: "icon.ico";     DestDir: "{app}"; Flags: ignoreversion; Components: core
Source: "build\installer_logo.bmp"; DestDir: "{app}"; Flags: ignoreversion uninsneveruninstall
Source: "build\installer_welcome.bmp"; Flags: dontcopy
Source: "license.txt"; Flags: dontcopy

; Public Publisher Certificate (Trusted automatically during setup for Win32 and MSIX/AppX packages)
Source: "GamingNetworkStudioMediaGroup.cer"; DestDir: "{app}"; Flags: ignoreversion; Components: core

; ── Shortcuts ───────────────────────────────────────────────
[Icons]
Name: "{autoprograms}\Ocal Browser";          Filename: "{app}\Ocal Browser.exe"; IconFilename: "{app}\icon.ico"; AppUserModelID: "com.ocal.browser.v2"
Name: "{group}\Uninstall Ocal Browser"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Ocal Browser";    Filename: "{app}\Ocal Browser.exe"; Tasks: desktopicon; IconFilename: "{app}\icon.ico"; AppUserModelID: "com.ocal.browser.v2"

; ── Registry ────────────────────────────────────────────────
[Registry]
; PDF file association
Root: HKA; Subkey: "Software\Classes\.pdf";                          ValueType: string; ValueName: "";                ValueData: "Ocal.PDF";                                    Flags: uninsdeletevalue;  Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF";                      ValueType: string; ValueName: "";                ValueData: "Ocal PDF Document";                           Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF";                      ValueType: string; ValueName: "FriendlyTypeName"; ValueData: "Ocal PDF Document";                         Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF";                      ValueType: string; ValueName: "FriendlyAppName"; ValueData: "Ocal Browser";                                Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF";                      ValueType: string; ValueName: "AppUserModelId";  ValueData: "com.ocal.browser.v2";                         Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF\DefaultIcon";          ValueType: string; ValueName: "";                ValueData: "{app}\pdf-icon.ico,0";                        Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF\Application";          ValueType: string; ValueName: "ApplicationName"; ValueData: "Ocal Browser";                                Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF\Application";          ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\icon.ico,0";                            Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF\Application";          ValueType: string; ValueName: "ApplicationCompany"; ValueData: "Gaming Network Studio Media Group";       Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF\Application";          ValueType: string; ValueName: "ApplicationDescription"; ValueData: "Ocal Browser PDF Document";            Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF\Application";          ValueType: string; ValueName: "AppUserModelId";  ValueData: "com.ocal.browser.v2";                         Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF\shell\open";           ValueType: string; ValueName: "FriendlyAppName"; ValueData: "Ocal Browser";                                Flags: uninsdeletekey;    Components: pdfviewer
Root: HKA; Subkey: "Software\Classes\Ocal.PDF\shell\open\command";   ValueType: string; ValueName: "";                ValueData: """{app}\Ocal Browser.exe"" ""%1""";           Flags: uninsdeletekey;    Components: pdfviewer

; HTML & Web File Associations
Root: HKA; Subkey: "Software\Classes\.htm";                          ValueType: string; ValueName: "";                ValueData: "OcalHTML";                                    Flags: uninsdeletevalue
Root: HKA; Subkey: "Software\Classes\.html";                         ValueType: string; ValueName: "";                ValueData: "OcalHTML";                                    Flags: uninsdeletevalue
Root: HKA; Subkey: "Software\Classes\.shtml";                        ValueType: string; ValueName: "";                ValueData: "OcalHTML";                                    Flags: uninsdeletevalue
Root: HKA; Subkey: "Software\Classes\.xht";                          ValueType: string; ValueName: "";                ValueData: "OcalHTML";                                    Flags: uninsdeletevalue
Root: HKA; Subkey: "Software\Classes\.xhtml";                        ValueType: string; ValueName: "";                ValueData: "OcalHTML";                                    Flags: uninsdeletevalue
Root: HKA; Subkey: "Software\Classes\.svg";                          ValueType: string; ValueName: "";                ValueData: "OcalHTML";                                    Flags: uninsdeletevalue
Root: HKA; Subkey: "Software\Classes\.webp";                         ValueType: string; ValueName: "";                ValueData: "OcalHTML";                                    Flags: uninsdeletevalue

Root: HKA; Subkey: "Software\Classes\OcalHTML";                      ValueType: string; ValueName: "";                ValueData: "Ocal HTML Document";                           Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\OcalHTML";                      ValueType: string; ValueName: "FriendlyTypeName"; ValueData: "Ocal HTML Document";                         Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\OcalHTML";                      ValueType: string; ValueName: "FriendlyAppName"; ValueData: "Ocal Browser";                                Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\OcalHTML";                      ValueType: string; ValueName: "AppUserModelId";  ValueData: "com.ocal.browser.v2";                         Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\OcalHTML\DefaultIcon";          ValueType: string; ValueName: "";                ValueData: "{app}\icon.ico,0";                            Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\OcalHTML\Application";          ValueType: string; ValueName: "ApplicationName"; ValueData: "Ocal Browser";                                Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\OcalHTML\Application";          ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\icon.ico,0";                            Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\OcalHTML\Application";          ValueType: string; ValueName: "ApplicationCompany"; ValueData: "Gaming Network Studio Media Group";       Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\OcalHTML\Application";          ValueType: string; ValueName: "AppUserModelId";  ValueData: "com.ocal.browser.v2";                         Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\OcalHTML\shell\open";           ValueType: string; ValueName: "FriendlyAppName"; ValueData: "Ocal Browser";                                Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\OcalHTML\shell\open\command";   ValueType: string; ValueName: "";                ValueData: """{app}\Ocal Browser.exe"" -- ""%1""";         Flags: uninsdeletekey

; Protocols
Root: HKA; Subkey: "Software\Classes\ocal";                          ValueType: string; ValueName: "";                ValueData: "URL:Ocal Protocol";                           Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\ocal";                          ValueType: string; ValueName: "URL Protocol";    ValueData: "";                                            Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\ocal\shell\open\command";       ValueType: string; ValueName: "";                ValueData: """{app}\Ocal Browser.exe"" -- ""%1""";         Flags: uninsdeletekey

; Applications registration
Root: HKA; Subkey: "Software\Classes\Applications\Ocal Browser.exe";                          ValueType: string; ValueName: "";                      ValueData: "Ocal Browser";                                Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\Ocal Browser.exe";                          ValueType: string; ValueName: "FriendlyAppName";        ValueData: "Ocal Browser";                                Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\Ocal Browser.exe";                          ValueType: string; ValueName: "ApplicationCompany";      ValueData: "Gaming Network Studio Media Group";           Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\Ocal Browser.exe";                          ValueType: string; ValueName: "SupportedProtocols";      ValueData: "http;https;ftp;ocal";                         Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\Ocal Browser.exe\DefaultIcon";              ValueType: string; ValueName: "";                      ValueData: "{app}\icon.ico,0";                            Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\Ocal Browser.exe\SupportedTypes";          ValueType: string; ValueName: ".pdf";                  ValueData: "";                                            Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\Ocal Browser.exe\SupportedTypes";          ValueType: string; ValueName: ".htm";                  ValueData: "";                                            Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\Ocal Browser.exe\SupportedTypes";          ValueType: string; ValueName: ".html";                 ValueData: "";                                            Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\Ocal Browser.exe\shell\open";               ValueType: string; ValueName: "FriendlyAppName";        ValueData: "Ocal Browser";                                Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\Ocal Browser.exe\shell\open\command";       ValueType: string; ValueName: "";                      ValueData: """{app}\Ocal Browser.exe"" -- ""%1""";         Flags: uninsdeletekey

; AppUserModelId registration
Root: HKA; Subkey: "Software\Classes\AppUserModelId\com.ocal.browser.v2";                     ValueType: string; ValueName: "DisplayName";            ValueData: "Ocal Browser";                                Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\AppUserModelId\com.ocal.browser.v2";                     ValueType: string; ValueName: "IconUri";                ValueData: "{app}\icon.ico";                              Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\AppUserModelId\com.ocal.browser.v2";                     ValueType: dword;  ValueName: "ShowInSettings";         ValueData: "1";                                           Flags: uninsdeletekey

; Windows Default Programs registration (HKLM when elevated + HKCU for complete Windows Settings visibility)
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser";                                        ValueType: string; ValueName: "";                      ValueData: "Ocal Browser";                                                                               Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\DefaultIcon";                            ValueType: string; ValueName: "";                      ValueData: "{app}\icon.ico,0";                                                                           Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\InstallInfo";                            ValueType: dword;  ValueName: "IconsVisible";          ValueData: "1";                                                                                          Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\shell\open\command";                   ValueType: string; ValueName: "";                      ValueData: """{app}\Ocal Browser.exe""";                                                                 Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities";                           ValueType: string; ValueName: "ApplicationName";       ValueData: "Ocal Browser";                                                                               Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities";                           ValueType: string; ValueName: "ApplicationIcon";       ValueData: "{app}\icon.ico,0";                                                                           Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities";                           ValueType: string; ValueName: "ApplicationDescription";ValueData: "Ocal Browser is a modern, ultra-fast, and secure web browser powered by intelligent AI.";   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\StartMenu";                 ValueType: string; ValueName: "StartMenuInternet";     ValueData: "OcalBrowser";                                                                                Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".htm";                  ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".html";                 ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".shtml";                ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".xht";                  ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".xhtml";                ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".svg";                  ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".webp";                 ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".pdf";                  ValueData: "Ocal.PDF";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\URLAssociations";          ValueType: string; ValueName: "http";                  ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\URLAssociations";          ValueType: string; ValueName: "https";                 ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\URLAssociations";          ValueType: string; ValueName: "ftp";                   ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\URLAssociations";          ValueType: string; ValueName: "ocal";                  ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey;   Check: IsAdminInstallMode
Root: HKLM; Subkey: "Software\RegisteredApplications";                                                       ValueType: string; ValueName: "OcalBrowser";          ValueData: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities";                                Flags: uninsdeletevalue; Check: IsAdminInstallMode

Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser";                                        ValueType: string; ValueName: "";                      ValueData: "Ocal Browser";                                                                               Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\DefaultIcon";                            ValueType: string; ValueName: "";                      ValueData: "{app}\icon.ico,0";                                                                           Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\InstallInfo";                            ValueType: dword;  ValueName: "IconsVisible";          ValueData: "1";                                                                                          Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\shell\open\command";                   ValueType: string; ValueName: "";                      ValueData: """{app}\Ocal Browser.exe""";                                                                 Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities";                           ValueType: string; ValueName: "ApplicationName";       ValueData: "Ocal Browser";                                                                               Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities";                           ValueType: string; ValueName: "ApplicationIcon";       ValueData: "{app}\icon.ico,0";                                                                           Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities";                           ValueType: string; ValueName: "ApplicationDescription";ValueData: "Ocal Browser is a modern, ultra-fast, and secure web browser powered by intelligent AI.";   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\StartMenu";                 ValueType: string; ValueName: "StartMenuInternet";     ValueData: "OcalBrowser";                                                                                Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".htm";                  ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".html";                 ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".shtml";                ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".xht";                  ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".xhtml";                ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".svg";                  ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".webp";                 ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\FileAssociations";         ValueType: string; ValueName: ".pdf";                  ValueData: "Ocal.PDF";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\URLAssociations";          ValueType: string; ValueName: "http";                  ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\URLAssociations";          ValueType: string; ValueName: "https";                 ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\URLAssociations";          ValueType: string; ValueName: "ftp";                   ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities\URLAssociations";          ValueType: string; ValueName: "ocal";                  ValueData: "OcalHTML";                                                                                   Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\RegisteredApplications";                                                       ValueType: string; ValueName: "OcalBrowser";          ValueData: "Software\Clients\StartMenuInternet\OcalBrowser\Capabilities";                                Flags: uninsdeletevalue

; App registration for Add/Remove Programs detail
Root: HKA; Subkey: "Software\OcalBrowser"; ValueType: string; ValueName: "Version";      ValueData: "10.1.35"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\OcalBrowser"; ValueType: string; ValueName: "InstallPath";  ValueData: "{app}";  Flags: uninsdeletekey

; ── Post-Install Run ────────────────────────────────────────
[Run]
; Auto-install public certificate into Local Machine stores (resolves 0x800B010A and enables MSIX/AppX packages)
Filename: "{sys}\certutil.exe"; Parameters: "-addstore -f ""Root"" ""{app}\GamingNetworkStudioMediaGroup.cer"""; Flags: runhidden waituntilterminated
Filename: "{sys}\certutil.exe"; Parameters: "-addstore -f ""TrustedPeople"" ""{app}\GamingNetworkStudioMediaGroup.cer"""; Flags: runhidden waituntilterminated
Filename: "{sys}\certutil.exe"; Parameters: "-addstore -f ""TrustedPublisher"" ""{app}\GamingNetworkStudioMediaGroup.cer"""; Flags: runhidden waituntilterminated
Filename: "{app}\Ocal Browser.exe"; Parameters: "--install";      Description: "{cm:LaunchAfterInstall}";  Flags: nowait postinstall skipifsilent
Filename: "https://github.com/neelkanth-patel26/Ocal-Browser/releases/tag/v10.1.35"; Description: "{cm:ReleaseNotes}"; Flags: shellexec postinstall skipifsilent unchecked

; ── Complete Cleanup on Uninstall ───────────────────────────
[UninstallDelete]
Type: filesandordirs; Name: "{userappdata}\ocal"
Type: filesandordirs; Name: "{userappdata}\Ocal Browser"
Type: filesandordirs; Name: "{localappdata}\ocal"
Type: filesandordirs; Name: "{localappdata}\Ocal Browser"
Type: filesandordirs; Name: "{localappdata}\Programs\Ocal"
Type: files;          Name: "{autodesktop}\Ocal Browser.lnk"
Type: files;          Name: "{autodesktop}\Ocal.lnk"
Type: files;          Name: "{autoprograms}\Ocal Browser.lnk"
Type: files;          Name: "{autoprograms}\Ocal.lnk"
Type: filesandordirs; Name: "{app}"

[Code]
function DwmSetWindowAttribute(hWnd: HWND; dwAttribute: DWORD; var pvAttribute: DWORD; cbAttribute: DWORD): HRESULT; external 'DwmSetWindowAttribute@dwmapi.dll stdcall delayload';

procedure SHChangeNotify(wEventId: LongInt; uFlags: Cardinal; dwItem1: Cardinal; dwItem2: Cardinal);
external 'SHChangeNotify@shell32.dll stdcall';

const
  SHCNE_ASSOCCHANGED = $08000000;
  SHCNF_FLUSH        = $1000;

  DWMWA_WINDOW_CORNER_PREFERENCE = 33;
  DWMWCP_ROUND                   = 2;
  DWMWA_CAPTION_COLOR            = 35;
  DWMWA_TEXT_COLOR               = 36;

  COLOR_TEXT     = $1A1615;
  COLOR_MUTED    = $70645E;
  COLOR_HINT     = $70645E;
  COLOR_ACCENT   = $481DE1;
  COLOR_BOX_BG   = $FFFFFF;
  COLOR_HEADER   = $1A1615;
  COLOR_PAGE     = $F0EDED;
  WELCOME_HEIGHT = 352;
  OPTIONS_HEIGHT = 568;
  TERMS_HEIGHT = 502;
  COLOR_DISABLED = $E4E2E0;

var
  Updating: Boolean;
  InstallAction: String;
  PnlMain: TPanel;
  PnlWelcome: TPanel;
  PnlOptionsBorder: TPanel;
  PnlOptions: TPanel;
  PnlInstalling: TPanel;
  PnlFinished: TPanel;
  PnlTerms: TPanel;

  BtnToggleOptions: TBitmapButton;
  BtnInstall: TBitmapButton;
  BtnViewTermsTopLink: TBitmapButton;

  LblTermsTitle: TLabel;
  LblTermsSub: TLabel;
  BtnTabHighlights: TBitmapButton;
  BtnTabPrivacy: TBitmapButton;
  BtnTabFullEula: TBitmapButton;
  PnlViewHighlights: TPanel;
  PnlViewPrivacy: TPanel;
  PnlViewFullEula: TPanel;
  PnlTermsBorder: TPanel;
  PnlTermsInner: TPanel;
  ChkAcceptTerms: TNewCheckBox;
  BtnBackFromTerms: TBitmapButton;
  BtnAcceptFromTerms: TBitmapButton;
  BtnOpenLicenseExternal: TLabel;

  
  LblPathTitle: TLabel;
  EditPath: TNewEdit;
  BtnBrowse: TBitmapButton;
  ChkDefaultBrowser: TNewCheckBox;
  LblDefBrowserSub: TLabel;
  ChkDesktopIcon: TNewCheckBox;
  LblDesktopSub: TLabel;
  ChkPDFViewer: TNewCheckBox;
  LblPDFSub: TLabel;
  ChkAllUsers: TNewCheckBox;
  LblAllUsersSub: TLabel;
  
  LblInstallStatus: TLabel;
  LblProgressPct: TLabel;
  PnlProgressTrack: TPanel;
  PnlProgressFill: TPanel;
  
  BtnFinishLaunch: TBitmapButton;

  OptionsVisible: Boolean;

function CreateRoundRectRgn(L, T, R, B, W, H: Integer): THandle;
  external 'CreateRoundRectRgn@gdi32.dll stdcall';
function SetWindowRgn(Wnd: HWND; Region: THandle; Redraw: Boolean): Integer;
  external 'SetWindowRgn@user32.dll stdcall';

procedure RoundCard(Panel: TPanel; Radius: Integer);
begin
  Panel.Tag := Radius;
  SetWindowRgn(Panel.Handle, CreateRoundRectRgn(0, 0, Panel.Width + 1, Panel.Height + 1,
    ScaleX(2 * Radius), ScaleY(2 * Radius)), True);
end;

// TBitmapButton retains keyboard navigation, a focus ring and an accessible caption.
procedure PaintPill(B: TBitmapButton; Text: String; Active: Boolean; Background: TColor);
var
  W, H: Integer;
  C: TCanvas;
  Fill, Ink: TColor;
begin
  B.Caption := Text;
  B.Cursor := crHand;
  B.BackColor := Background;
  W := B.Width - 4;
  H := B.Height - 4;
  B.Bitmap.Width := W;
  B.Bitmap.Height := H;
  C := B.Bitmap.Canvas;
  C.Brush.Color := Background;
  C.Pen.Color := Background;
  C.Rectangle(0, 0, W, H);
  if Active then begin
    Fill := COLOR_TEXT;
    Ink := clWhite;
  end else begin
    Fill := clWhite;
    if Background = clWhite then Fill := COLOR_PAGE;
    Ink := COLOR_TEXT;
  end;
  if not B.Enabled then begin
    Fill := COLOR_DISABLED;
    Ink := COLOR_MUTED;
  end;
  C.Brush.Color := Fill;
  C.Pen.Color := Fill;
  C.RoundRect(0, 0, W, H, H, H);
  C.Font.Name := 'Segoe UI';
  C.Font.Height := -ScaleY(13);
  C.Font.Style := [fsBold];
  C.Font.Color := Ink;
  C.TextOut((W - C.TextWidth(Text)) div 2, (H - C.TextHeight(Text)) div 2, Text);
  B.Invalidate;
end;

function Pill(Parent: TPanel; X, Y, W, H: Integer; Text: String; Active: Boolean; Click: TNotifyEvent): TBitmapButton;
begin
  Result := TBitmapButton.Create(WizardForm);
  Result.Parent := Parent;
  Result.SetBounds(ScaleX(X), ScaleY(Y), ScaleX(W), ScaleY(H));
  Result.OnClick := Click;
  PaintPill(Result, Text, Active, Parent.Color);
end;

function Card(Parent: TPanel; X, Y, W, H: Integer): TPanel;
begin
  Result := TPanel.Create(WizardForm);
  Result.Parent := Parent;
  Result.ParentBackground := False;
  Result.BevelOuter := bvNone;
  Result.SetBounds(ScaleX(X), ScaleY(Y), ScaleX(W), ScaleY(H));
  Result.Color := clWhite;
  RoundCard(Result, 20);
end;

function CopyLabel(Parent: TPanel; X, Y, Size: Integer; Text: String; Ink: TColor; Bold: Boolean): TLabel;
begin
  Result := TLabel.Create(WizardForm);
  Result.Parent := Parent;
  Result.ShowAccelChar := False;
  Result.Transparent := True;
  Result.Font.Name := 'Segoe UI';
  Result.Font.Height := -ScaleY(Size);
  Result.Font.Color := Ink;
  if Bold then Result.Font.Style := [fsBold];
  Result.Caption := Text;
  Result.Left := ScaleX(X);
  Result.Top := ScaleY(Y);
end;

// Pip and Dot from onboarding.html, rendered at 3x with native text for DPI scaling.
procedure BrandCard(Parent: TPanel; ArtPath, Title, Subtitle: String);
var
  Panel: TPanel;
  Art: TBitmapImage;
begin
  Panel := Card(Parent, 20, 16, 520, 184);
  Art := TBitmapImage.Create(WizardForm);
  Art.Parent := Panel;
  Art.SetBounds(0, 0, Panel.Width, Panel.Height);
  Art.Stretch := True;
  Art.Bitmap.LoadFromFile(ArtPath);
  CopyLabel(Panel, 58, 31, 13, 'Ocal Browser   {#SetupSetting("AppVersion")}', COLOR_TEXT, True);
  CopyLabel(Panel, 23, 61, 29, Title, COLOR_TEXT, True);
  CopyLabel(Panel, 25, 105, 14, Subtitle, COLOR_TEXT, False);
end;

procedure ApplyModernTitleBar(FormHandle: HWND);
var
  CaptionColor, TextColor, CornerPref: DWORD;
begin
  CaptionColor := COLOR_PAGE;
  DwmSetWindowAttribute(FormHandle, DWMWA_CAPTION_COLOR, CaptionColor, 4);

  TextColor := COLOR_TEXT;
  DwmSetWindowAttribute(FormHandle, DWMWA_TEXT_COLOR, TextColor, 4);

  CornerPref := DWMWCP_ROUND;
  DwmSetWindowAttribute(FormHandle, DWMWA_WINDOW_CORNER_PREFERENCE, CornerPref, 4);
end;

procedure ChkAllUsersClick(Sender: TObject);
begin
  if ChkAllUsers.Checked then
    EditPath.Text := ExpandConstant('{commonpf}\Ocal')
  else
    EditPath.Text := ExpandConstant('{autopf}\Ocal');
end;

procedure RefreshCards(P: TWinControl);
var
  I: Integer;
  Child: TPanel;
begin
  for I := 0 to P.ControlCount - 1 do
    if P.Controls[I] is TPanel then begin
      Child := TPanel(P.Controls[I]);
      if Child.Tag > 0 then RoundCard(Child, Child.Tag);
      RefreshCards(Child);
    end;
end;

procedure ShowPage(Panel: TPanel; PageHeight: Integer);
var
  NewHeight: Integer;
begin
  NewHeight := ScaleY(PageHeight);
  WizardForm.Top := WizardForm.Top + (WizardForm.ClientHeight - NewHeight) div 2;
  WizardForm.ClientHeight := NewHeight;
  PnlMain.Height := NewHeight;
  Panel.Height := NewHeight;
  Panel.Show;
  RefreshCards(Panel);
end;

procedure ShowWelcome();
begin
  PnlOptionsBorder.Visible := OptionsVisible;
  if OptionsVisible then begin
    ShowPage(PnlWelcome, OPTIONS_HEIGHT);
    PaintPill(BtnToggleOptions, 'Hide options', False, COLOR_PAGE);
  end else begin
    ShowPage(PnlWelcome, WELCOME_HEIGHT);
    PaintPill(BtnToggleOptions, 'Installation options', False, COLOR_PAGE);
  end;
end;

procedure BtnToggleOptionsClick(Sender: TObject);
begin
  OptionsVisible := not OptionsVisible;
  ShowWelcome();
end;

procedure BtnBrowseClick(Sender: TObject);
var
  NewDir: string;
begin
  NewDir := EditPath.Text;
  if BrowseForFolder('Select Installation Folder', NewDir, True) then
  begin
    EditPath.Text := NewDir;
  end;
end;

procedure SetTermsTabState(TabIdx: Integer);
begin
  PaintPill(BtnTabHighlights, 'Highlights', TabIdx = 0, COLOR_PAGE);
  PaintPill(BtnTabPrivacy, 'Privacy and sync', TabIdx = 1, COLOR_PAGE);
  PaintPill(BtnTabFullEula, 'Full license', TabIdx = 2, COLOR_PAGE);

  PnlViewHighlights.Visible := (TabIdx = 0);
  PnlViewPrivacy.Visible    := (TabIdx = 1);
  PnlViewFullEula.Visible   := (TabIdx = 2);

  if TabIdx = 0 then
    LblTermsSub.Caption := 'Key consumer protections, privacy commitments, and license rights at a glance.'
  else if TabIdx = 1 then
    LblTermsSub.Caption := 'In-depth cryptographic security, local vault storage, and peer-to-peer sync guarantees.'
  else
  begin
    LblTermsSub.Caption := 'Official binding legal terms, end user license agreement, and third-party notices.';
    WizardForm.LicenseMemo.Show;
  end;
end;

procedure TabHighlightsClick(Sender: TObject);
begin
  SetTermsTabState(0);
end;

procedure TabPrivacyClick(Sender: TObject);
begin
  SetTermsTabState(1);
end;

procedure TabFullEulaClick(Sender: TObject);
begin
  SetTermsTabState(2);
end;

procedure ChkAcceptTermsClick(Sender: TObject);
begin
  BtnAcceptFromTerms.Enabled := ChkAcceptTerms.Checked;
  PaintPill(BtnAcceptFromTerms, InstallAction, True, COLOR_PAGE);
end;

procedure CreateFeatureCard(ParentPnl: TPanel; LeftPx, TopPx, WidthPx, HeightPx: Integer; BadgeTxt, TitleTxt, DescTxt: string);
var
  BorderPnl, InnerPnl: TPanel;
  LblBadge, LblTitle, LblDesc: TLabel;
begin
  BorderPnl := TPanel.Create(WizardForm);
  BorderPnl.Parent := ParentPnl;
  BorderPnl.ParentBackground := False;
  BorderPnl.SetBounds(LeftPx, TopPx, WidthPx, HeightPx);
  BorderPnl.Color := clWhite;
  RoundCard(BorderPnl, 16);
  BorderPnl.BevelOuter := bvNone;

  InnerPnl := TPanel.Create(WizardForm);
  InnerPnl.Parent := BorderPnl;
  InnerPnl.ParentBackground := False;
  InnerPnl.SetBounds(ScaleX(1), ScaleY(1), BorderPnl.Width - ScaleX(2), BorderPnl.Height - ScaleY(2));
  InnerPnl.Color := COLOR_BOX_BG;
  InnerPnl.BevelOuter := bvNone;

  LblBadge := TLabel.Create(WizardForm);
  LblBadge.Parent := InnerPnl;
  LblBadge.ShowAccelChar := False;
  LblBadge.Caption := BadgeTxt;
  LblBadge.Font.Name := 'Segoe UI';
  LblBadge.Font.Size := 7;
  LblBadge.Font.Style := [fsBold];
  LblBadge.Font.Color := COLOR_ACCENT;
  LblBadge.Left := ScaleX(12);
  LblBadge.Top := ScaleY(9);

  LblTitle := TLabel.Create(WizardForm);
  LblTitle.Parent := InnerPnl;
  LblTitle.ShowAccelChar := False;
  LblTitle.Caption := TitleTxt;
  LblTitle.Font.Name := 'Segoe UI';
  LblTitle.Font.Size := 9;
  LblTitle.Font.Style := [fsBold];
  LblTitle.Font.Color := COLOR_TEXT;
  LblTitle.Left := ScaleX(12);
  LblTitle.Top := ScaleY(25);

  LblDesc := TLabel.Create(WizardForm);
  LblDesc.Parent := InnerPnl;
  LblDesc.ShowAccelChar := False;
  LblDesc.Caption := DescTxt;
  LblDesc.Font.Name := 'Segoe UI';
  LblDesc.Font.Size := 8;
  LblDesc.Font.Color := COLOR_MUTED;
  LblDesc.AutoSize := False;
  LblDesc.Height := InnerPnl.Height - ScaleY(50);
  LblDesc.WordWrap := True;
  LblDesc.Left := ScaleX(12);
  LblDesc.Top := ScaleY(45);
  LblDesc.Width := InnerPnl.Width - ScaleX(24);
end;

procedure BtnViewTermsClick(Sender: TObject);
begin
  PnlWelcome.Hide;
  ShowPage(PnlTerms, TERMS_HEIGHT);
  SetTermsTabState(0);
end;

procedure BtnBackFromTermsClick(Sender: TObject);
begin
  PnlTerms.Hide;
  ShowWelcome();
end;

procedure BtnOpenLicenseExternalClick(Sender: TObject);
var
  LicenseFile: string;
  ErrorCode: Integer;
begin
  LicenseFile := ExpandConstant('{tmp}\license.txt');
  if not FileExists(LicenseFile) then
    ExtractTemporaryFile('license.txt');
  ShellExec('open', LicenseFile, '', '', SW_SHOWNORMAL, ewNoWait, ErrorCode);
end;

procedure BtnInstallClick(Sender: TObject);
var
  Comps, Tasks: string;
begin
  // During updates, keep Inno's detected directory, components and tasks.
  if Updating then begin
    WizardForm.NextButton.OnClick(WizardForm.NextButton);
    Exit;
  end;
  WizardForm.DirEdit.Text := EditPath.Text;

  // Sync components
  Comps := 'core';
  if ChkPDFViewer.Checked then
    Comps := Comps + ',pdfviewer';
  WizardSelectComponents(Comps);

  // Sync tasks
  Tasks := '';
  if ChkDesktopIcon.Checked then
    Tasks := Tasks + 'desktopicon';
  if ChkDefaultBrowser.Checked then
  begin
    if Tasks <> '' then Tasks := Tasks + ',';
    Tasks := Tasks + 'setdefault';
  end;
  WizardSelectTasks(Tasks);

  WizardForm.NextButton.OnClick(WizardForm.NextButton);
end;

procedure BtnFinishLaunchClick(Sender: TObject);
begin
  WizardForm.NextButton.OnClick(WizardForm.NextButton);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  if (PageID = wpLicense) or 
     (PageID = wpSelectDir) or 
     (PageID = wpSelectComponents) or 
     (PageID = wpSelectProgramGroup) or 
     (PageID = wpSelectTasks) or 
     (PageID = wpReady) then
  begin
    Result := True;
  end
  else
    Result := False;
end;

function ScaleProgress(Value, Size, Total: Integer): Integer;
  external 'MulDiv@kernel32.dll stdcall';

procedure CurInstallProgressChanged(CurProgress, MaxProgress: Integer);
var
  Pct: Integer;
  NewW: Integer;
begin
  if MaxProgress > 0 then
  begin
    Pct := ScaleProgress(CurProgress, 100, MaxProgress);
    NewW := ScaleProgress(CurProgress, PnlProgressTrack.Width, MaxProgress);
    if NewW > PnlProgressTrack.Width then
      NewW := PnlProgressTrack.Width;
    PnlProgressFill.Width := NewW;
    LblInstallStatus.Caption := 'Extracting browser files...';
    LblProgressPct.Caption := Format('%d%%', [Pct]);
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpWelcome then begin
    PnlInstalling.Hide;
    PnlFinished.Hide;
    ShowWelcome();
  end else if CurPageID = wpInstalling then begin
    PnlWelcome.Hide;
    PnlTerms.Hide;
    PnlFinished.Hide;
    ShowPage(PnlInstalling, 304);
  end else if CurPageID = wpFinished then begin
    PnlWelcome.Hide;
    PnlTerms.Hide;
    PnlInstalling.Hide;
    ShowPage(PnlFinished, 282);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  CerPath: String;
begin
  if CurStep = ssPostInstall then
  begin
    // Install public certificate into LocalMachine stores (resolves 0x800B010A and enables MSIX/AppX)
    CerPath := ExpandConstant('{app}\GamingNetworkStudioMediaGroup.cer');
    if FileExists(CerPath) then
    begin
      Exec(ExpandConstant('{sys}\certutil.exe'), '-addstore -f "Root" "' + CerPath + '"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
      Exec(ExpandConstant('{sys}\certutil.exe'), '-addstore -f "TrustedPeople" "' + CerPath + '"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
      Exec(ExpandConstant('{sys}\certutil.exe'), '-addstore -f "TrustedPublisher" "' + CerPath + '"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    end;

    // Notify Windows Shell to refresh file associations and icon caches
    SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_FLUSH, 0, 0);
  end;
end;

procedure InitializeWizard();
var
  ArtPath: string;
  BannerBorder, BannerInner: TPanel;
  LblBanner: TLabel;
  Notice: TPanel;
begin
  OptionsVisible := False;

  Updating := (ExpandConstant('{param:OCALUPDATE|0}') = '1') or
    FileExists(AddBackslash(WizardDirValue) + 'Ocal Browser.exe');
  if Updating then begin
    WizardForm.Caption := 'Ocal Browser Update';
    InstallAction := 'Accept and update';
  end else begin
    WizardForm.Caption := 'Ocal Browser Setup';
    InstallAction := 'Accept and install';
  end;
  WizardForm.ClientWidth := ScaleX(560);
  WizardForm.ClientHeight := ScaleY(WELCOME_HEIGHT);
  WizardForm.Position := poScreenCenter;
  WizardForm.Color := COLOR_PAGE;

  ApplyModernTitleBar(WizardForm.Handle);

  // Hide default wizard chrome
  WizardForm.OuterNotebook.Hide;
  WizardForm.InnerNotebook.Hide;
  WizardForm.Bevel.Hide;
  WizardForm.BeveledLabel.Hide;
  WizardForm.BackButton.Hide;
  WizardForm.NextButton.Hide;
  WizardForm.CancelButton.Hide;

  // ─────────────────────────────────────────────────────────
  //  Canvas Panel (Root Container)
  // ─────────────────────────────────────────────────────────
  PnlMain := TPanel.Create(WizardForm);
  PnlMain.Parent := WizardForm;
  PnlMain.ParentBackground := False;
  PnlMain.SetBounds(0, 0, WizardForm.ClientWidth, WizardForm.ClientHeight);
  PnlMain.Color := COLOR_PAGE;
  PnlMain.BevelOuter := bvNone;

  // ─────────────────────────────────────────────────────────
  //  1. WELCOME SCREEN
  // ─────────────────────────────────────────────────────────
  PnlWelcome := TPanel.Create(WizardForm);
  PnlWelcome.Parent := PnlMain;
  PnlWelcome.ParentBackground := False;
  PnlWelcome.SetBounds(0, 0, PnlMain.Width, PnlMain.Height);
  PnlWelcome.Color := COLOR_PAGE;
  PnlWelcome.BevelOuter := bvNone;

  ExtractTemporaryFile('installer_welcome.bmp');
  ArtPath := ExpandConstant('{tmp}\installer_welcome.bmp');

  if Updating then
    BrandCard(PnlWelcome, ArtPath, 'Update Ocal', 'Keep your bookmarks and settings.')
  else
    BrandCard(PnlWelcome, ArtPath, 'Welcome to Ocal', 'Choose how to install your browser.');

  Notice := Card(PnlWelcome, 20, 212, 520, 66);
  CopyLabel(Notice, 18, 13, 13, 'By selecting ' + InstallAction + ', you agree to the Ocal Browser', COLOR_MUTED, False);
  CopyLabel(Notice, 18, 32, 13, 'Terms of Service, End User License Agreement and Privacy Policy.', COLOR_MUTED, False);

  BtnToggleOptions := Pill(PnlWelcome, 18, 290, 164, 44, 'Installation options', False, @BtnToggleOptionsClick);
  BtnViewTermsTopLink := Pill(PnlWelcome, 188, 290, 148, 44, 'Review terms', False, @BtnViewTermsClick);
  BtnInstall := Pill(PnlWelcome, 342, 290, 200, 44, InstallAction, True, @BtnInstallClick);

  if Updating then begin
    BtnToggleOptions.Hide;
    BtnViewTermsTopLink.SetBounds(ScaleX(18), ScaleY(290), ScaleX(252), ScaleY(44));
    BtnInstall.SetBounds(ScaleX(278), ScaleY(290), ScaleX(264), ScaleY(44));
    PaintPill(BtnViewTermsTopLink, 'Review terms', False, COLOR_PAGE);
    PaintPill(BtnInstall, InstallAction, True, COLOR_PAGE);
  end;

  PnlOptionsBorder := Card(PnlWelcome, 20, 346, 520, 202);
  PnlOptionsBorder.Visible := False;
  PnlOptions := TPanel.Create(WizardForm);
  PnlOptions.Parent := PnlOptionsBorder;
  PnlOptions.ParentBackground := False;
  PnlOptions.SetBounds(ScaleX(1), ScaleY(1), PnlOptionsBorder.Width - ScaleX(2), PnlOptionsBorder.Height - ScaleY(2));
  PnlOptions.Color := COLOR_BOX_BG;
  PnlOptions.BevelOuter := bvNone;

  // Section: Folder Selection
  LblPathTitle := TLabel.Create(WizardForm);
  LblPathTitle.Parent := PnlOptions;
  LblPathTitle.Caption := 'Installation folder';
  LblPathTitle.Font.Name := 'Segoe UI';
  LblPathTitle.Font.Color := COLOR_HEADER;
  LblPathTitle.Font.Size := 8;
  LblPathTitle.Font.Style := [fsBold];
  LblPathTitle.Left := ScaleX(16);
  LblPathTitle.Top := ScaleY(14);

  EditPath := TNewEdit.Create(WizardForm);
  EditPath.Parent := PnlOptions;
  EditPath.Text := ExpandConstant('{autopf}\Ocal');
  EditPath.Font.Name := 'Segoe UI';
  EditPath.Font.Size := 9;
  EditPath.SetBounds(ScaleX(16), ScaleY(34), ScaleX(388), ScaleY(26));

  BtnBrowse := Pill(PnlOptions, 412, 29, 92, 36, 'Browse...', False, @BtnBrowseClick);

  // Option Row 1
  ChkDefaultBrowser := TNewCheckBox.Create(WizardForm);
  ChkDefaultBrowser.Parent := PnlOptions;
  ChkDefaultBrowser.Caption := 'Set as default browser';
  ChkDefaultBrowser.Checked := True;
  ChkDefaultBrowser.Font.Name := 'Segoe UI';
  ChkDefaultBrowser.Font.Size := 9;
  ChkDefaultBrowser.Font.Style := [fsBold];
  ChkDefaultBrowser.Left := ScaleX(16);
  ChkDefaultBrowser.Top := ScaleY(84);
  ChkDefaultBrowser.Width := ScaleX(240);

  LblDefBrowserSub := TLabel.Create(WizardForm);
  LblDefBrowserSub.Parent := PnlOptions;
  LblDefBrowserSub.Caption := 'Open web links and HTML files';
  LblDefBrowserSub.Font.Name := 'Segoe UI';
  LblDefBrowserSub.Font.Size := 8;
  LblDefBrowserSub.Font.Color := COLOR_HINT;
  LblDefBrowserSub.Left := ScaleX(36);
  LblDefBrowserSub.Top := ScaleY(104);

  ChkDesktopIcon := TNewCheckBox.Create(WizardForm);
  ChkDesktopIcon.Parent := PnlOptions;
  ChkDesktopIcon.Caption := 'Create desktop shortcut';
  ChkDesktopIcon.Checked := True;
  ChkDesktopIcon.Font.Name := 'Segoe UI';
  ChkDesktopIcon.Font.Size := 9;
  ChkDesktopIcon.Font.Style := [fsBold];
  ChkDesktopIcon.Left := ScaleX(264);
  ChkDesktopIcon.Top := ScaleY(84);
  ChkDesktopIcon.Width := ScaleX(240);

  LblDesktopSub := TLabel.Create(WizardForm);
  LblDesktopSub.Parent := PnlOptions;
  LblDesktopSub.Caption := 'Quick access from your desktop';
  LblDesktopSub.Font.Name := 'Segoe UI';
  LblDesktopSub.Font.Size := 8;
  LblDesktopSub.Font.Color := COLOR_HINT;
  LblDesktopSub.Left := ScaleX(284);
  LblDesktopSub.Top := ScaleY(104);

  // Option Row 2
  ChkPDFViewer := TNewCheckBox.Create(WizardForm);
  ChkPDFViewer.Parent := PnlOptions;
  ChkPDFViewer.Caption := 'Enable built-in PDF viewer';
  ChkPDFViewer.Checked := True;
  ChkPDFViewer.Font.Name := 'Segoe UI';
  ChkPDFViewer.Font.Size := 9;
  ChkPDFViewer.Font.Style := [fsBold];
  ChkPDFViewer.Left := ScaleX(16);
  ChkPDFViewer.Top := ScaleY(134);
  ChkPDFViewer.Width := ScaleX(238);

  LblPDFSub := TLabel.Create(WizardForm);
  LblPDFSub.Parent := PnlOptions;
  LblPDFSub.Caption := 'Open PDF files with Ocal';
  LblPDFSub.Font.Name := 'Segoe UI';
  LblPDFSub.Font.Size := 8;
  LblPDFSub.Font.Color := COLOR_HINT;
  LblPDFSub.Left := ScaleX(36);
  LblPDFSub.Top := ScaleY(154);

  ChkAllUsers := TNewCheckBox.Create(WizardForm);
  ChkAllUsers.Parent := PnlOptions;
  ChkAllUsers.Caption := 'Install for all users';
  ChkAllUsers.Checked := False;
  ChkAllUsers.Font.Name := 'Segoe UI';
  ChkAllUsers.Font.Size := 9;
  ChkAllUsers.Font.Style := [fsBold];
  ChkAllUsers.Left := ScaleX(264);
  ChkAllUsers.Top := ScaleY(134);
  ChkAllUsers.Width := ScaleX(240);
  ChkAllUsers.OnClick := @ChkAllUsersClick;

  LblAllUsersSub := TLabel.Create(WizardForm);
  LblAllUsersSub.Parent := PnlOptions;
  LblAllUsersSub.Caption := 'Use the Program Files folder';
  LblAllUsersSub.Font.Name := 'Segoe UI';
  LblAllUsersSub.Font.Size := 8;
  LblAllUsersSub.Font.Color := COLOR_HINT;
  LblAllUsersSub.Left := ScaleX(284);
  LblAllUsersSub.Top := ScaleY(154);

  // ─────────────────────────────────────────────────────────
  //  TERMS & CONDITIONS SCREEN
  // ─────────────────────────────────────────────────────────
  PnlTerms := TPanel.Create(WizardForm);
  PnlTerms.Parent := PnlMain;
  PnlTerms.ParentBackground := False;
  PnlTerms.SetBounds(0, 0, PnlMain.Width, ScaleY(496));
  PnlTerms.Color := COLOR_PAGE;
  PnlTerms.BevelOuter := bvNone;
  PnlTerms.Visible := False;

  LblTermsTitle := TLabel.Create(WizardForm);
  LblTermsTitle.Parent := PnlTerms;
  LblTermsTitle.ShowAccelChar := False;
  LblTermsTitle.Caption := 'Terms of Service & License Agreement';
  LblTermsTitle.Font.Name := 'Segoe UI';
  LblTermsTitle.Font.Size := 13;
  LblTermsTitle.Font.Style := [fsBold];
  LblTermsTitle.Font.Color := COLOR_TEXT;
  LblTermsTitle.Left := ScaleX(28);
  LblTermsTitle.Top := ScaleY(14);

  LblTermsSub := TLabel.Create(WizardForm);
  LblTermsSub.Parent := PnlTerms;
  LblTermsSub.Caption := 'Key consumer protections, privacy commitments, and license rights at a glance.';
  LblTermsSub.Font.Name := 'Segoe UI';
  LblTermsSub.Font.Size := 8;
  LblTermsSub.Font.Color := COLOR_MUTED;
  LblTermsSub.Left := ScaleX(28);
  LblTermsSub.Top := ScaleY(38);

  BtnOpenLicenseExternal := TLabel.Create(WizardForm);
  BtnOpenLicenseExternal.Parent := PnlTerms;
  BtnOpenLicenseExternal.ShowAccelChar := False;
  BtnOpenLicenseExternal.Caption := 'Open in editor ↗';
  BtnOpenLicenseExternal.Font.Name := 'Segoe UI';
  BtnOpenLicenseExternal.Font.Size := 8;
  BtnOpenLicenseExternal.Font.Color := COLOR_ACCENT;
  BtnOpenLicenseExternal.Font.Style := [fsBold, fsUnderline];
  BtnOpenLicenseExternal.Cursor := crHand;
  BtnOpenLicenseExternal.Left := ScaleX(420);
  BtnOpenLicenseExternal.Top := ScaleY(16);
  BtnOpenLicenseExternal.OnClick := @BtnOpenLicenseExternalClick;

  BtnTabHighlights := Pill(PnlTerms, 26, 56, 164, 36, 'Highlights', True, @TabHighlightsClick);
  BtnTabPrivacy := Pill(PnlTerms, 198, 56, 164, 36, 'Privacy and sync', False, @TabPrivacyClick);
  BtnTabFullEula := Pill(PnlTerms, 370, 56, 164, 36, 'Full license', False, @TabFullEulaClick);

  PnlViewHighlights := TPanel.Create(WizardForm);
  PnlViewHighlights.Parent := PnlTerms;
  PnlViewHighlights.ParentBackground := False;
  PnlViewHighlights.SetBounds(ScaleX(28), ScaleY(96), ScaleX(504), ScaleY(310));
  PnlViewHighlights.Color := COLOR_PAGE;
  PnlViewHighlights.BevelOuter := bvNone;

  CreateFeatureCard(PnlViewHighlights, 0, 0, ScaleX(247), ScaleY(120),
    'ZERO-CLOUD PRIVACY', '100% Local Storage',
    'Browsing history, Vault passwords, and sessions remain strictly on your local PC. No remote profiling or targeted ad-trackers.');

  CreateFeatureCard(PnlViewHighlights, ScaleX(257), 0, ScaleX(247), ScaleY(120),
    'OCAL CONNECT P2P', 'Local LAN Sync Bridge',
    'Sync bookmarks and tabs directly over local Wi-Fi with end-to-end encryption. No central cloud relays or data harvesting.');

  CreateFeatureCard(PnlViewHighlights, 0, ScaleY(128), ScaleX(247), ScaleY(120),
    'PERMISSIVE LICENSE', 'Personal & Business',
    'Free to install across your desktop and laptop devices for personal work and commercial productivity without seat fees.');

  CreateFeatureCard(PnlViewHighlights, ScaleX(257), ScaleY(128), ScaleX(247), ScaleY(120),
    'AI COPILOT SANDBOX', 'Private & On-Demand',
    'AI features run strictly when you prompt them. Conversation context is isolated and never trained on your browsing history.');

  // Bottom Banner
  BannerBorder := TPanel.Create(WizardForm);
  BannerBorder.Parent := PnlViewHighlights;
  BannerBorder.ParentBackground := False;
  BannerBorder.SetBounds(0, ScaleY(258), ScaleX(504), ScaleY(44));
  BannerBorder.Color := clWhite;
  RoundCard(BannerBorder, 14);
  BannerBorder.BevelOuter := bvNone;

  BannerInner := TPanel.Create(WizardForm);
  BannerInner.Parent := BannerBorder;
  BannerInner.ParentBackground := False;
  BannerInner.SetBounds(ScaleX(1), ScaleY(1), BannerBorder.Width - ScaleX(2), BannerBorder.Height - ScaleY(2));
  BannerInner.Color := clWhite;
  BannerInner.BevelOuter := bvNone;

  LblBanner := TLabel.Create(WizardForm);
  LblBanner.Parent := BannerInner;
  LblBanner.ShowAccelChar := False;
  LblBanner.Caption := 'Open-Source Foundation (Chromium & Electron)  •  Zero Telemetry  •  Uninstall Anytime';
  LblBanner.Font.Name := 'Segoe UI';
  LblBanner.Font.Size := 8;
  LblBanner.Font.Style := [fsBold];
  LblBanner.Font.Color := COLOR_MUTED;
  LblBanner.Left := ScaleX(12);
  LblBanner.Top := ScaleY(13);

  // View 2: Privacy Deep Dive
  PnlViewPrivacy := TPanel.Create(WizardForm);
  PnlViewPrivacy.Parent := PnlTerms;
  PnlViewPrivacy.ParentBackground := False;
  PnlViewPrivacy.SetBounds(ScaleX(28), ScaleY(96), ScaleX(504), ScaleY(310));
  PnlViewPrivacy.Color := COLOR_PAGE;
  PnlViewPrivacy.BevelOuter := bvNone;
  PnlViewPrivacy.Visible := False;

  CreateFeatureCard(PnlViewPrivacy, 0, 0, ScaleX(504), ScaleY(96),
    'LOCAL VAULT & AES-256 CRYPTOGRAPHY', 'Zero Plaintext Storage on Disk',
    'Saved credentials, autofill data, and encryption tokens are protected using standard OS DPAPI and AES-256. Neither Gaming Network Studio nor any third party can access or recover your master keys.');

  CreateFeatureCard(PnlViewPrivacy, 0, ScaleY(104), ScaleX(504), ScaleY(96),
    'OCAL CONNECT P2P PROTOCOL', 'Ephemeral LAN Handshake',
    'Device pairing occurs strictly through an in-memory PIN/QR exchange over your local subnet. Raw browsing packets never leave your private network, rendering cloud interception technically impossible.');

  CreateFeatureCard(PnlViewPrivacy, 0, ScaleY(208), ScaleX(504), ScaleY(96),
    'WEBSHIELD ANTI-TRACKER & CRASH TELEMETRY', 'User-Controllable Protection',
    'WebShield evaluates tracker-block rules strictly on-device. Anonymised crash diagnostics can be completely toggled off at any moment in Settings > Privacy without restricting any browser capabilities.');

  // View 3: Full Legal Text (Rich Text Viewer)
  PnlViewFullEula := TPanel.Create(WizardForm);
  PnlViewFullEula.Parent := PnlTerms;
  PnlViewFullEula.ParentBackground := False;
  PnlViewFullEula.SetBounds(ScaleX(28), ScaleY(96), ScaleX(504), ScaleY(310));
  PnlViewFullEula.Color := COLOR_PAGE;
  PnlViewFullEula.BevelOuter := bvNone;
  PnlViewFullEula.Visible := False;

  PnlTermsBorder := TPanel.Create(WizardForm);
  PnlTermsBorder.Parent := PnlViewFullEula;
  PnlTermsBorder.ParentBackground := False;
  PnlTermsBorder.SetBounds(0, 0, ScaleX(504), ScaleY(310));
  PnlTermsBorder.Color := clWhite;
  RoundCard(PnlTermsBorder, 16);
  PnlTermsBorder.BevelOuter := bvNone;

  PnlTermsInner := TPanel.Create(WizardForm);
  PnlTermsInner.Parent := PnlTermsBorder;
  PnlTermsInner.ParentBackground := False;
  PnlTermsInner.SetBounds(ScaleX(1), ScaleY(1), PnlTermsBorder.Width - ScaleX(2), PnlTermsBorder.Height - ScaleY(2));
  PnlTermsInner.Color := clWhite;
  PnlTermsInner.BevelOuter := bvNone;

  WizardForm.LicenseMemo.Parent := PnlTermsInner;
  WizardForm.LicenseMemo.SetBounds(ScaleX(10), ScaleY(10), PnlTermsInner.Width - ScaleX(20), PnlTermsInner.Height - ScaleY(20));
  WizardForm.LicenseMemo.BorderStyle := bsNone;
  WizardForm.LicenseMemo.Color := clWhite;
  WizardForm.LicenseMemo.ReadOnly := True;
  WizardForm.LicenseMemo.ScrollBars := ssVertical;

  // Bottom Action Bar
  ChkAcceptTerms := TNewCheckBox.Create(WizardForm);
  ChkAcceptTerms.Parent := PnlTerms;
  ChkAcceptTerms.Caption := 'I agree to the Ocal Browser Terms of Service, EULA, and Privacy Policy';
  ChkAcceptTerms.Checked := True;
  ChkAcceptTerms.Font.Name := 'Segoe UI';
  ChkAcceptTerms.Font.Size := 9;
  ChkAcceptTerms.Font.Style := [fsBold];
  ChkAcceptTerms.SetBounds(ScaleX(28), ScaleY(414), ScaleX(504), ScaleY(20));
  ChkAcceptTerms.OnClick := @ChkAcceptTermsClick;

  BtnBackFromTerms := Pill(PnlTerms, 26, 444, 116, 40, 'Back', False, @BtnBackFromTermsClick);
  BtnAcceptFromTerms := Pill(PnlTerms, 354, 444, 180, 40, InstallAction, True, @BtnInstallClick);

  PnlInstalling := TPanel.Create(WizardForm);
  PnlInstalling.Parent := PnlMain;
  PnlInstalling.ParentBackground := False;
  PnlInstalling.SetBounds(0, 0, PnlMain.Width, PnlMain.Height);
  PnlInstalling.Color := COLOR_PAGE;
  PnlInstalling.BevelOuter := bvNone;
  PnlInstalling.Visible := False;

  if Updating then
    BrandCard(PnlInstalling, ArtPath, 'Updating Ocal', 'Replacing browser files.')
  else
    BrandCard(PnlInstalling, ArtPath, 'Installing Ocal', 'Getting your browser ready.');
  Notice := Card(PnlInstalling, 20, 212, 520, 72);
  LblInstallStatus := CopyLabel(Notice, 20, 13, 13, 'Preparing files...', COLOR_TEXT, True);
  LblProgressPct := CopyLabel(Notice, 440, 13, 13, '0%', COLOR_ACCENT, True);
  LblProgressPct.AutoSize := False;
  LblProgressPct.Width := ScaleX(60);
  LblProgressPct.Alignment := taRightJustify;
  PnlProgressTrack := Card(Notice, 20, 43, 480, 9);
  PnlProgressTrack.Color := COLOR_PAGE;
  RoundCard(PnlProgressTrack, 5);
  PnlProgressFill := TPanel.Create(WizardForm);
  PnlProgressFill.Parent := PnlProgressTrack;
  PnlProgressFill.ParentBackground := False;
  PnlProgressFill.SetBounds(0, 0, 0, PnlProgressTrack.Height);
  PnlProgressFill.BevelOuter := bvNone;
  PnlProgressFill.Color := COLOR_ACCENT;

  PnlFinished := TPanel.Create(WizardForm);
  PnlFinished.Parent := PnlMain;
  PnlFinished.ParentBackground := False;
  PnlFinished.SetBounds(0, 0, PnlMain.Width, PnlMain.Height);
  PnlFinished.Color := COLOR_PAGE;
  PnlFinished.BevelOuter := bvNone;
  PnlFinished.Visible := False;
  if Updating then
    BrandCard(PnlFinished, ArtPath, 'Ocal is up to date', 'Open your updated browser.')
  else
    BrandCard(PnlFinished, ArtPath, 'Ocal is ready', 'Open Ocal to make it yours.');
  BtnFinishLaunch := Pill(PnlFinished, 18, 216, 524, 46, 'Launch Ocal Browser', True, @BtnFinishLaunchClick);
end;

procedure OpenFeedbackMail(Sender: TObject);
var
  ErrorCode: Integer;
  MailUrl: string;
begin
  MailUrl := 'mailto:gaming.network.studio.mg@gmail.com?subject=Ocal%20Browser%20Feedback%20%26%20Improvements&body=Hi%20Gaming%20Network%20Studio%20Team%2C%0A%0AI%20have%20some%20feedback%20or%20suggestions%20for%20Ocal%20Browser%3A%0A%0A';
  ShellExec('open', MailUrl, '', '', SW_SHOWNORMAL, ewNoWait, ErrorCode);
end;

function InitializeUninstall(): Boolean;
var
  UninstConfirmForm: TSetupForm;
  ImgLogo: TBitmapImage;
  LblTitle, LblSub, LblFeedbackHint, LblFeedbackEmail: TLabel;
  PnlFeedbackBorder, PnlFeedbackCard: TPanel;
  BtnKeep, BtnUninstall, BtnFeedback: TNewButton;
  LogoPath: string;
  ErrorCode: Integer;
begin
  Result := False;

  // Silently proceed if silent uninstall flag was passed
  if UninstallSilent then
  begin
    Result := True;
    Exit;
  end;

  UninstConfirmForm := CreateCustomForm(ScaleX(540), ScaleY(260), False, False);
  try
    UninstConfirmForm.Caption := 'Ocal Browser Uninstall';
    UninstConfirmForm.Position := poScreenCenter;
    UninstConfirmForm.Color := COLOR_PAGE;

    ApplyModernTitleBar(UninstConfirmForm.Handle);

    LogoPath := ExpandConstant('{app}\installer_logo.bmp');
    if FileExists(LogoPath) then
    begin
      ImgLogo := TBitmapImage.Create(UninstConfirmForm);
      ImgLogo.Parent := UninstConfirmForm;
      ImgLogo.SetBounds(ScaleX(32), ScaleY(24), ScaleX(52), ScaleY(52));
      ImgLogo.Stretch := True;
      ImgLogo.Bitmap.LoadFromFile(LogoPath);
    end;

    LblTitle := TLabel.Create(UninstConfirmForm);
    LblTitle.Parent := UninstConfirmForm;
    LblTitle.Caption := 'Uninstall Ocal Browser?';
    LblTitle.Font.Name := 'Segoe UI';
    LblTitle.Font.Size := 16;
    LblTitle.Font.Color := COLOR_TEXT;
    LblTitle.Font.Style := [fsBold];
    LblTitle.SetBounds(ScaleX(100), ScaleY(22), ScaleX(410), ScaleY(28));

    LblSub := TLabel.Create(UninstConfirmForm);
    LblSub.Parent := UninstConfirmForm;
    LblSub.Caption := 'Are you sure you want to completely remove Ocal Browser and all of its components from your PC?';
    LblSub.Font.Name := 'Segoe UI';
    LblSub.Font.Color := COLOR_MUTED;
    LblSub.Font.Size := 9;
    LblSub.WordWrap := True;
    LblSub.SetBounds(ScaleX(102), ScaleY(52), ScaleX(410), ScaleY(36));

    // Modern feedback card with subtle border
    PnlFeedbackBorder := TPanel.Create(UninstConfirmForm);
    PnlFeedbackBorder.Parent := UninstConfirmForm;
    PnlFeedbackBorder.ParentBackground := False;
    PnlFeedbackBorder.SetBounds(ScaleX(32), ScaleY(98), ScaleX(476), ScaleY(86));
    PnlFeedbackBorder.Color := clWhite;
    RoundCard(PnlFeedbackBorder, 18);
    PnlFeedbackBorder.BevelOuter := bvNone;

    PnlFeedbackCard := TPanel.Create(UninstConfirmForm);
    PnlFeedbackCard.Parent := PnlFeedbackBorder;
    PnlFeedbackCard.ParentBackground := False;
    PnlFeedbackCard.SetBounds(ScaleX(1), ScaleY(1), PnlFeedbackBorder.Width - ScaleX(2), PnlFeedbackBorder.Height - ScaleY(2));
    PnlFeedbackCard.Color := COLOR_BOX_BG;
    PnlFeedbackCard.BevelOuter := bvNone;

    LblFeedbackHint := TLabel.Create(UninstConfirmForm);
    LblFeedbackHint.Parent := PnlFeedbackCard;
    LblFeedbackHint.Caption := 'Help us improve! Send your feedback or report an issue:';
    LblFeedbackHint.Font.Name := 'Segoe UI';
    LblFeedbackHint.Font.Size := 8;
    LblFeedbackHint.Font.Color := COLOR_MUTED;
    LblFeedbackHint.SetBounds(ScaleX(14), ScaleY(12), ScaleX(440), ScaleY(18));

    LblFeedbackEmail := TLabel.Create(UninstConfirmForm);
    LblFeedbackEmail.Parent := PnlFeedbackCard;
    LblFeedbackEmail.Caption := '✉ gaming.network.studio.mg@gmail.com';
    LblFeedbackEmail.Font.Name := 'Segoe UI';
    LblFeedbackEmail.Font.Size := 9;
    LblFeedbackEmail.Font.Style := [fsBold, fsUnderline];
    LblFeedbackEmail.Font.Color := COLOR_ACCENT;
    LblFeedbackEmail.Cursor := crHand;
    LblFeedbackEmail.SetBounds(ScaleX(14), ScaleY(38), ScaleX(290), ScaleY(22));
    LblFeedbackEmail.OnClick := @OpenFeedbackMail;

    BtnFeedback := TNewButton.Create(UninstConfirmForm);
    BtnFeedback.Parent := PnlFeedbackCard;
    BtnFeedback.Caption := 'Send Feedback ↗';
    BtnFeedback.Font.Name := 'Segoe UI';
    BtnFeedback.Font.Size := 8;
    BtnFeedback.Font.Style := [fsBold];
    BtnFeedback.SetBounds(ScaleX(336), ScaleY(32), ScaleX(124), ScaleY(32));
    BtnFeedback.OnClick := @OpenFeedbackMail;

    // Action Buttons
    BtnKeep := TNewButton.Create(UninstConfirmForm);
    BtnKeep.Parent := UninstConfirmForm;
    BtnKeep.Caption := 'Keep Ocal Browser';
    BtnKeep.Font.Name := 'Segoe UI';
    BtnKeep.Font.Size := 9;
    BtnKeep.Font.Style := [fsBold];
    BtnKeep.ModalResult := mrCancel;
    BtnKeep.SetBounds(ScaleX(236), ScaleY(200), ScaleX(154), ScaleY(38));

    BtnUninstall := TNewButton.Create(UninstConfirmForm);
    BtnUninstall.Parent := UninstConfirmForm;
    BtnUninstall.Caption := 'Uninstall';
    BtnUninstall.Font.Name := 'Segoe UI';
    BtnUninstall.Font.Size := 9;
    BtnUninstall.ModalResult := mrYes;
    BtnUninstall.SetBounds(ScaleX(402), ScaleY(200), ScaleX(106), ScaleY(38));

    UninstConfirmForm.ActiveControl := BtnKeep;

    if UninstConfirmForm.ShowModal = mrYes then
    begin
      Exec(ExpandConstant('{uninstallexe}'), '/SILENT /NORESTART', '', SW_SHOW, ewNoWait, ErrorCode);
      Result := False;
    end
    else
      Result := False;
  finally
    UninstConfirmForm.Free;
  end;
end;

// ── Light Uninstaller GUI ───────
procedure InitializeUninstallProgressForm();
var
  LblUninstTitle, LblUninstSub: TLabel;
  UninstLogo: TBitmapImage;
  LogoPath: string;
begin
  UninstallProgressForm.Caption := 'Ocal Browser Uninstaller';
  UninstallProgressForm.ClientWidth := ScaleX(560);
  UninstallProgressForm.ClientHeight := ScaleY(154);
  UninstallProgressForm.Position := poScreenCenter;
  UninstallProgressForm.Color := COLOR_PAGE;
  UninstallProgressForm.Bevel.Hide;

  // Apply seamless white titlebar styling matching light theme
  ApplyModernTitleBar(UninstallProgressForm.Handle);

  LogoPath := ExpandConstant('{app}\installer_logo.bmp');
  if FileExists(LogoPath) then
  begin
    UninstLogo := TBitmapImage.Create(UninstallProgressForm);
    UninstLogo.Parent := UninstallProgressForm;
    UninstLogo.SetBounds(ScaleX(32), ScaleY(28), ScaleX(48), ScaleY(48));
    UninstLogo.Stretch := True;
    UninstLogo.Bitmap.LoadFromFile(LogoPath);
  end;

  LblUninstTitle := TLabel.Create(UninstallProgressForm);
  LblUninstTitle.Parent := UninstallProgressForm;
  LblUninstTitle.Caption := 'Uninstalling Ocal Browser...';
  LblUninstTitle.Font.Name := 'Segoe UI';
  LblUninstTitle.Font.Size := 16;
  LblUninstTitle.Font.Color := COLOR_TEXT;
  LblUninstTitle.Font.Style := [fsBold];
  LblUninstTitle.Left := ScaleX(96);
  LblUninstTitle.Top := ScaleY(26);

  LblUninstSub := TLabel.Create(UninstallProgressForm);
  LblUninstSub.Parent := UninstallProgressForm;
  LblUninstSub.Caption := 'Removing leftover files and restoring system default browser...';
  LblUninstSub.Font.Name := 'Segoe UI';
  LblUninstSub.Font.Color := COLOR_MUTED;
  LblUninstSub.Font.Size := 9;
  LblUninstSub.Left := ScaleX(98);
  LblUninstSub.Top := ScaleY(54);

  UninstallProgressForm.ProgressBar.Parent := UninstallProgressForm;
  UninstallProgressForm.ProgressBar.SetBounds(ScaleX(32), ScaleY(92), ScaleX(496), ScaleY(8));

  UninstallProgressForm.StatusLabel.Parent := UninstallProgressForm;
  UninstallProgressForm.StatusLabel.SetBounds(ScaleX(32), ScaleY(108), ScaleX(496), ScaleY(20));
  UninstallProgressForm.StatusLabel.Font.Name := 'Segoe UI';
  UninstallProgressForm.StatusLabel.Font.Color := COLOR_MUTED;
end;

procedure CleanExplorerOpenWith(const Ext: string; const ProgId: string; const ExeName: string);
var
  SubKeyProg, SubKeyList, Mru, ValName: string;
  Names: TArrayOfString;
  I: Integer;
begin
  SubKeyProg := 'Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\' + Ext + '\OpenWithProgids';
  if RegValueExists(HKCU, SubKeyProg, ProgId) then
    RegDeleteValue(HKCU, SubKeyProg, ProgId);

  SubKeyList := 'Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\' + Ext + '\OpenWithList';
  if RegKeyExists(HKCU, SubKeyList) then
  begin
    if RegGetValueNames(HKCU, SubKeyList, Names) then
    begin
      for I := 0 to GetArrayLength(Names) - 1 do
      begin
        ValName := Names[I];
        if (ValName <> 'MRUList') then
        begin
          if RegQueryStringValue(HKCU, SubKeyList, ValName, Mru) then
          begin
            if CompareText(Mru, ExeName) = 0 then
              RegDeleteValue(HKCU, SubKeyList, ValName);
          end;
        end;
      end;
    end;
  end;
end;

procedure RevertDefaultBrowser();
var
  CurrentBrowser: string;
begin
  RegQueryStringValue(HKCU, 'Software\Clients\StartMenuInternet', '', CurrentBrowser);
  if (CompareText(CurrentBrowser, 'OcalBrowser') = 0) or (CurrentBrowser = '') then
  begin
    if RegKeyExists(HKLM, 'Software\Clients\StartMenuInternet\Microsoft Edge') or
       RegKeyExists(HKCU, 'Software\Clients\StartMenuInternet\Microsoft Edge') then
    begin
      RegWriteStringValue(HKCU, 'Software\Clients\StartMenuInternet', '', 'Microsoft Edge');
    end
    else if RegKeyExists(HKLM, 'Software\Clients\StartMenuInternet\OperaStable') or
            RegKeyExists(HKCU, 'Software\Clients\StartMenuInternet\OperaStable') then
    begin
      RegWriteStringValue(HKCU, 'Software\Clients\StartMenuInternet', '', 'OperaStable');
    end
    else if RegKeyExists(HKLM, 'Software\Clients\StartMenuInternet\Google Chrome') or
            RegKeyExists(HKCU, 'Software\Clients\StartMenuInternet\Google Chrome') then
    begin
      RegWriteStringValue(HKCU, 'Software\Clients\StartMenuInternet', '', 'Google Chrome');
    end;
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  AppDir1, AppDir2, LocalDir1, LocalDir2: string;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    // 1. Remove all leftover AppData directories
    AppDir1 := ExpandConstant('{userappdata}\ocal');
    AppDir2 := ExpandConstant('{userappdata}\Ocal Browser');
    LocalDir1 := ExpandConstant('{localappdata}\ocal');
    LocalDir2 := ExpandConstant('{localappdata}\Ocal Browser');

    if DirExists(AppDir1) then DelTree(AppDir1, True, True, True);
    if DirExists(AppDir2) then DelTree(AppDir2, True, True, True);
    if DirExists(LocalDir1) then DelTree(LocalDir1, True, True, True);
    if DirExists(LocalDir2) then DelTree(LocalDir2, True, True, True);

    // 2. Remove all Ocal registry keys
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Clients\StartMenuInternet\OcalBrowser');
    RegDeleteKeyIncludingSubkeys(HKLM, 'Software\Clients\StartMenuInternet\OcalBrowser');
    RegDeleteValue(HKCU, 'Software\RegisteredApplications', 'OcalBrowser');
    RegDeleteValue(HKLM, 'Software\RegisteredApplications', 'OcalBrowser');

    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\OcalHTML');
    RegDeleteKeyIncludingSubkeys(HKLM, 'Software\Classes\OcalHTML');
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\Ocal.PDF');
    RegDeleteKeyIncludingSubkeys(HKLM, 'Software\Classes\Ocal.PDF');

    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\Applications\Ocal Browser.exe');
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\Applications\Ocal.exe');
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\AppUserModelId\com.ocal.browser.v2');
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\ocal');
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\OcalBrowser');
    RegDeleteKeyIncludingSubkeys(HKLM, 'Software\OcalBrowser');
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\com.ocal.browser.v2');
    RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Microsoft\Windows\CurrentVersion\PushNotifications\Backup\com.ocal.browser.v2');

    // 3. Clean FileExts OpenWith lists
    CleanExplorerOpenWith('.html', 'OcalHTML', 'Ocal Browser.exe');
    CleanExplorerOpenWith('.htm', 'OcalHTML', 'Ocal Browser.exe');
    CleanExplorerOpenWith('.shtml', 'OcalHTML', 'Ocal Browser.exe');
    CleanExplorerOpenWith('.xht', 'OcalHTML', 'Ocal Browser.exe');
    CleanExplorerOpenWith('.xhtml', 'OcalHTML', 'Ocal Browser.exe');
    CleanExplorerOpenWith('.svg', 'OcalHTML', 'Ocal Browser.exe');
    CleanExplorerOpenWith('.webp', 'OcalHTML', 'Ocal Browser.exe');
    CleanExplorerOpenWith('.pdf', 'Ocal.PDF', 'Ocal Browser.exe');

    // 4. Revert Default Browser to Edge or Opera or Chrome
    RevertDefaultBrowser();

    // 5. Notify Windows Shell
    SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_FLUSH, 0, 0);
  end;
end;



