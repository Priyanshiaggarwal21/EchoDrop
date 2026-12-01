using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Windows.Devices.WiFiDirect;
using Windows.Foundation;
using Windows.Security.Credentials;

// WinRT events use registration tokens; PowerShell's CLR event adapter cannot
// subscribe to them. Keep native callbacks here, never on a PowerShell runspace.
public sealed class EchoDropNearbyWifi : IDisposable
{
    readonly WiFiDirectAdvertisementPublisher publisher = new WiFiDirectAdvertisementPublisher();
    readonly WiFiDirectConnectionListener listener = new WiFiDirectConnectionListener();
    readonly ConcurrentQueue<WiFiDirectConnectionRequest> requests = new ConcurrentQueue<WiFiDirectConnectionRequest>();
    readonly List<WiFiDirectDevice> devices = new List<WiFiDirectDevice>();
    WiFiDirectConnectionRequest pendingRequest;
    IAsyncOperation<WiFiDirectDevice> pendingTask;
    DateTime pendingSince;
    volatile bool disposed;
    public string Status { get { return publisher.Status.ToString(); } }

    public EchoDropNearbyWifi(string ssid, string password)
    {
        publisher.Advertisement.IsAutonomousGroupOwnerEnabled = true;
        publisher.Advertisement.LegacySettings.IsEnabled = true;
        publisher.Advertisement.LegacySettings.Ssid = ssid;
        publisher.Advertisement.LegacySettings.Passphrase = new PasswordCredential { Password = password };
        listener.ConnectionRequested += OnRequest;
    }
    void OnRequest(WiFiDirectConnectionListener sender, WiFiDirectConnectionRequestedEventArgs args)
    {
        var request = args.GetConnectionRequest();
        if (disposed || requests.Count >= 8) request.Dispose();
        else requests.Enqueue(request);
    }
    public void Start() { publisher.Start(); }
    public void Tick()
    {
        for (int i = devices.Count - 1; i >= 0; i--)
            if (devices[i].ConnectionStatus != WiFiDirectConnectionStatus.Connected) { devices[i].Dispose(); devices.RemoveAt(i); }
        if (pendingTask != null)
        {
            if (pendingTask.Status == AsyncStatus.Started && (DateTime.UtcNow - pendingSince).TotalSeconds > 8)
                throw new TimeoutException("Nearby connection timed out.");
            if (pendingTask.Status == AsyncStatus.Started) return;
            if (pendingTask.Status == AsyncStatus.Completed) { var device = pendingTask.GetResults(); if (device != null) devices.Add(device); }
            pendingTask.Close();
            pendingRequest.Dispose(); pendingTask = null; pendingRequest = null;
        }
        WiFiDirectConnectionRequest next;
        if (!requests.TryDequeue(out next)) return;
        if (devices.Count >= 8) { next.Dispose(); return; }
        pendingRequest = next; pendingSince = DateTime.UtcNow;
        // This call stays on the owning STA thread. Only queue insertion occurs
        // on a native callback thread. Network access still requires the PSK.
        pendingTask = WiFiDirectDevice.FromIdAsync(next.DeviceInformation.Id);
    }
    public void Dispose()
    {
        if (disposed) return;
        disposed = true; publisher.Stop(); listener.ConnectionRequested -= OnRequest;
        WiFiDirectConnectionRequest request;
        while (requests.TryDequeue(out request)) request.Dispose();
        if (pendingRequest != null) pendingRequest.Dispose();
        foreach (var device in devices) device.Dispose(); devices.Clear();
        if (pendingTask != null) { pendingTask.Completed = (operation, status) => { try { if (status == AsyncStatus.Completed) { var device = operation.GetResults(); if (device != null) device.Dispose(); } } finally { operation.Close(); } }; pendingTask.Cancel(); }
    }
}
public static class EchoDropStopPipe
{
    public static Task<string> Read() { return Task.Run(() => Console.ReadLine()); }
}
