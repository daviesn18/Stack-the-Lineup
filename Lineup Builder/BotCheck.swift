//
//  BotCheck.swift
//  Lineup Builder
//
//  The bot check (Cloudflare Turnstile) for email sign-in, sign-up and
//  password reset. The website's bot-check.html runs it in a small web view,
//  so the key can change without an app release. Apple and Google sign-in
//  don't need it.
//

import Combine
import SwiftUI
import WebKit

/// What bot-check.html tells the app.
nonisolated enum BotCheckMessage: Equatable {
    /// There's a box for the coach to tick.
    case interactive
    /// Finished. nil when no check is set up or it couldn't run.
    case done(token: String?)

    init?(_ body: Any) {
        guard let text = body as? String,
              let object = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return nil }
        switch object["type"] as? String {
        case "interactive":
            self = .interactive
        case "done":
            let token = object["token"] as? String
            self = .done(token: token?.isEmpty == false ? token : nil)
        default:
            return nil
        }
    }
}

final class BotCheck: NSObject, ObservableObject, WKScriptMessageHandler, WKNavigationDelegate {
    /// On screen only while a check runs, and visible only when `interactive`.
    @Published private(set) var webView: WKWebView?
    @Published private(set) var interactive = false

    private var waiting: CheckedContinuation<String?, Never>?
    private var giveUp: Task<Void, Never>?

    // See scripts/check-isolated-deinits.sh.
    nonisolated deinit {}

    /// A token for one request, or nil when the check couldn't run: Supabase
    /// decides whether it needed one.
    func token() async -> String? {
        finish(nil)
        return await withCheckedContinuation { continuation in
            waiting = continuation
            let configuration = WKWebViewConfiguration()
            configuration.userContentController.add(self, name: "botCheck")
            let view = WKWebView(frame: .zero, configuration: configuration)
            view.navigationDelegate = self
            view.isOpaque = false
            view.backgroundColor = .clear
            view.scrollView.isScrollEnabled = false
            view.load(URLRequest(url: SupabaseConfig.webAppURL.appending(path: "bot-check.html")))
            webView = view
            // The page gives up after 15 seconds; this covers it not loading.
            giveUp = Task { [weak self] in
                try? await Task.sleep(for: .seconds(20))
                if !Task.isCancelled { self?.finish(nil) }
            }
        }
    }

    private func finish(_ token: String?) {
        giveUp?.cancel()
        giveUp = nil
        // The web view keeps its message handler (self) alive until it's removed.
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "botCheck")
        webView?.navigationDelegate = nil
        webView = nil
        interactive = false
        waiting?.resume(returning: token)
        waiting = nil
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.webView === webView else { return }
        switch BotCheckMessage(message.body) {
        case .interactive:
            giveUp?.cancel()
            interactive = true
        case .done(let token):
            finish(token)
        case nil:
            break
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { finish(nil) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) { finish(nil) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { finish(nil) }
}

/// Goes above the sign-in button. Takes no room unless there's a box to tick.
struct BotCheckView: View {
    @ObservedObject var check: BotCheck

    var body: some View {
        if let webView = check.webView {
            // The page needs its real size to run, even while it's out of sight.
            Color.clear
                .frame(height: check.interactive ? 72 : 0)
                .padding(.bottom, check.interactive ? 0 : -12) // cancels the form's spacing
                .overlay(alignment: .top) {
                    WebViewHost(webView: webView)
                        .frame(height: 72)
                        .opacity(check.interactive ? 1 : 0)
                        .allowsHitTesting(check.interactive)
                        .accessibilityHidden(!check.interactive)
                }
        }
    }

    private struct WebViewHost: UIViewRepresentable {
        let webView: WKWebView
        func makeUIView(context: Context) -> WKWebView { webView }
        func updateUIView(_ uiView: WKWebView, context: Context) {}
    }
}
