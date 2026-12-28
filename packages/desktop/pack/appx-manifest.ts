/** The description that Windows reads of the Microsoft Store package. */
export interface StoreIdentity {
  /** These three come from the app's page in Partner Center, under Product identity. */
  name: string;
  publisher: string;
  publisherName: string;
}

const safe = (text: string) => text.replace(/[&<>"']/g, (mark) => `&#${mark.charCodeAt(0)};`);

export function appxManifest(identity: StoreIdentity, version: string): string {
  const { name, publisher, publisherName } = identity;
  return `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:desktop="http://schemas.microsoft.com/appx/manifest/desktop/windows10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap desktop rescap">
  <!-- The Store keeps the fourth number for itself. -->
  <Identity Name="${safe(name)}" Publisher="${safe(publisher)}" Version="${safe(version)}.0" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>RightThere</DisplayName>
    <PublisherDisplayName>${safe(publisherName)}</PublisherDisplayName>
    <Logo>assets\\StoreLogo.png</Logo>
  </Properties>
  <Resources>
    <Resource Language="en-us" />
  </Resources>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>
  <Applications>
    <Application Id="RightThere" Executable="app\\RightThere.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="RightThere" Description="Your personal AI teammate"
        BackgroundColor="transparent" Square150x150Logo="assets\\Square150x150Logo.png"
        Square44x44Logo="assets\\Square44x44Logo.png" />
      <Extensions>
        <desktop:Extension Category="windows.startupTask" Executable="app\\RightThere.exe" EntryPoint="Windows.FullTrustApplication">
          <desktop:StartupTask TaskId="RightThereStartup" Enabled="false" DisplayName="RightThere" />
        </desktop:Extension>
      </Extensions>
    </Application>
  </Applications>
  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
</Package>
`;
}
