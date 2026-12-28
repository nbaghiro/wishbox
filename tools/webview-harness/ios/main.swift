// The iOS WKWebView host for the determinism matrix: it opens the page the runner passes as
// `-url <page>` at launch, served on the host's 127.0.0.1, which the simulator shares.

import UIKit
import WebKit

final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        let view = WKWebView(frame: UIScreen.main.bounds, configuration: WKWebViewConfiguration())
        let controller = UIViewController()
        controller.view = view
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = controller
        window.makeKeyAndVisible()
        self.window = window
        let page = UserDefaults.standard.string(forKey: "url") ?? "about:blank"
        if let url = URL(string: page) {
            view.load(URLRequest(url: url))
        }
        return true
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(AppDelegate.self))
