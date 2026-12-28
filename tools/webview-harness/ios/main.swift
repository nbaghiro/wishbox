// The iOS WKWebView host for the determinism matrix: it opens the page the runner passes as
// `-url <page>` at launch, served on the host's 127.0.0.1, which the simulator shares. iOS 27
// stops an app that doesn't adopt the scene lifecycle, so the window comes from a scene.

import UIKit
import WebKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else {
            return
        }
        let view = WKWebView(
            frame: windowScene.coordinateSpace.bounds,
            configuration: WKWebViewConfiguration()
        )
        let controller = UIViewController()
        controller.view = view
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = controller
        window.makeKeyAndVisible()
        self.window = window
        let page = UserDefaults.standard.string(forKey: "url") ?? "about:blank"
        if let url = URL(string: page) {
            view.load(URLRequest(url: url))
        }
    }
}

final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        configurationForConnecting session: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(AppDelegate.self))
