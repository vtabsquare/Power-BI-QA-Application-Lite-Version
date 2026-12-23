; Inno Setup script: wraps the PyInstaller --onedir output into PBI-QA-Suite-Setup.exe
;   iscc /DAppVersion=2.0.0 packaging\installer.iss
; Per-user install (no admin rights): installs to %LOCALAPPDATA%\Programs\PBI QA Suite.
; User data (%LOCALAPPDATA%\PBI-QA-Suite) is kept on uninstall.

#ifndef AppVersion
  #define AppVersion "2.0.0"
#endif
#define AppName "PBI QA Suite"
#define AppExe "PBI-QA-Suite.exe"
#define SourceDir "..\dist\PBI-QA-Suite"

[Setup]
AppId={{6A8E2F4C-31B7-4F0E-9C59-7D2E4B1A9C3F}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=VTAB Square
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\dist\installer
OutputBaseFilename=PBI-QA-Suite-Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\{#AppExe}
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "*.env,.env,*.db"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent

[Code]
// The UI runs in Microsoft Edge WebView2 (built into Windows 11 and current Windows 10).
function WebView2Installed(): Boolean;
var
  V: String;
begin
  Result :=
    RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', V) or
    RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', V) or
    RegQueryStringValue(HKCU, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', V);
  if Result then
    Result := (V <> '') and (V <> '0.0.0.0');
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if not WebView2Installed() then
    MsgBox('Microsoft Edge WebView2 Runtime was not found. PBI QA Suite needs it to display its window.' + #13#10 +
           'Install it from https://developer.microsoft.com/microsoft-edge/webview2/ (Evergreen Runtime) if the app does not open.',
           mbInformation, MB_OK);
end;
