import UIKit
import WebKit
import AVFoundation

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.rootViewController = WebViewController()
        w.makeKeyAndVisible()
        window = w
        return true
    }
}

/// Sirve los archivos de la carpeta "www" en lectorpiel://app/... (contexto seguro para cámara y base de datos).
final class LocalScheme: NSObject, WKURLSchemeHandler {
    let root: URL = Bundle.main.resourceURL!.appendingPathComponent("www")

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst()))
        guard let data = try? Data(contentsOf: file) else {
            urlSchemeTask.didFailWithError(NSError(domain: "LectorDePiel", code: 404))
            return
        }
        let headers = [
            "Content-Type": LocalScheme.mime(file.pathExtension.lowercased()),
            "Content-Length": String(data.count),
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache"
        ]
        let resp = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        urlSchemeTask.didReceive(resp)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    static func mime(_ ext: String) -> String {
        switch ext {
        case "html": return "text/html; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json", "webmanifest": return "application/json"
        case "wasm": return "application/wasm"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "svg": return "image/svg+xml"
        default: return "application/octet-stream"
        }
    }
}

final class WebViewController: UIViewController, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    var web: WKWebView!
    let synth = AVSpeechSynthesizer()

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(LocalScheme(), forURLScheme: "lectorpiel")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let ucc = WKUserContentController()
        // Puente igual al de Android: guardar archivos y voz natural del iPhone.
        let bridge = """
        window.AndroidApp = {
          saveFile: function(n, t, b) { window.webkit.messageHandlers.lp.postMessage({ k: 'save', n: n, t: t, b: b }); },
          speak: function(x, q) { window.webkit.messageHandlers.lp.postMessage({ k: 'speak', x: String(x), q: q ? 1 : 0 }); },
          stopSpeaking: function() { window.webkit.messageHandlers.lp.postMessage({ k: 'stop' }); }
        };
        """
        ucc.addUserScript(WKUserScript(source: bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        ucc.add(self, name: "lp")
        config.userContentController = ucc

        web = WKWebView(frame: .zero, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .automatic
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0.98, green: 0.97, blue: 0.96, alpha: 1)
        view = web
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        web.load(URLRequest(url: URL(string: "lectorpiel://app/index.html")!))
    }

    // Da permiso de cámara a la página sin volver a preguntar (iOS ya pidió el permiso del sistema).
    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.grant)
    }

    // Enlaces externos se abren en Safari.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let u = navigationAction.request.url, u.scheme != "lectorpiel", u.scheme != "about", u.scheme != "blob", u.scheme != "data" {
            UIApplication.shared.open(u)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "Aceptar", style: .default) { _ in completionHandler(true) })
        present(a, animated: true)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String: Any], let k = m["k"] as? String else { return }
        switch k {
        case "save":
            guard let n = m["n"] as? String, let b = m["b"] as? String,
                  let data = Data(base64Encoded: b, options: .ignoreUnknownCharacters) else { return }
            let safe = n.replacingOccurrences(of: "/", with: "-")
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(safe.isEmpty ? "archivo" : safe)
            do { try data.write(to: url) } catch { return }
            let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            share.popoverPresentationController?.sourceView = view
            share.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            present(share, animated: true)
        case "speak":
            guard let x = m["x"] as? String else { return }
            if (m["q"] as? Int ?? 0) == 0 { synth.stopSpeaking(at: .immediate) }
            let u = AVSpeechUtterance(string: x)
            u.voice = WebViewController.bestSpanishVoice()
            u.rate = AVSpeechUtteranceDefaultSpeechRate * 0.98
            u.pitchMultiplier = 1.03
            synth.speak(u)
        case "stop":
            synth.stopSpeaking(at: .immediate)
        default:
            break
        }
    }

    // Elige la voz en español más natural instalada (prefiere calidad alta y acento latino).
    static func bestSpanishVoice() -> AVSpeechSynthesisVoice? {
        var best: AVSpeechSynthesisVoice?
        var bestScore = -1
        for v in AVSpeechSynthesisVoice.speechVoices() where v.language.hasPrefix("es") {
            var s = v.quality == .enhanced ? 50 : 0
            if #available(iOS 16.0, *), v.quality == .premium { s = 80 }
            if v.language == "es-MX" || v.language == "es-US" || v.language == "es-419" || v.language == "es-CO" { s += 25 }
            else if v.language == "es-ES" { s += 10 }
            if s > bestScore { bestScore = s; best = v }
        }
        return best ?? AVSpeechSynthesisVoice(language: "es-MX")
    }
}
