import SwiftUI
import WebKit

struct PDFsphereWebView: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        let webView = WKWebView(frame: .zero, configuration: config)
        webView.load(URLRequest(url: url))
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

struct ContentView: View {
    @AppStorage("pdfsphere_server_url") private var serverURL = "http://localhost:3000"
    @State private var activeURL: URL?

    var body: some View {
        Group {
            if let url = activeURL {
                VStack(spacing: 0) {
                    PDFsphereWebView(url: url)
                    HStack {
                        Button("Change Server") { activeURL = nil }
                            .font(.caption.bold())
                        Spacer()
                        Button("Admin Offline") {
                            activeURL = URL(string: "\(serverURL.trimmingCharacters(in: CharacterSet(charactersIn: "/")))/admin")
                        }
                        .font(.caption.bold())
                        .foregroundStyle(.red)
                    }
                    .padding(.horizontal)
                    .padding(.vertical, 8)
                    .background(Color(.systemBackground))
                }
            } else {
                VStack(spacing: 16) {
                    Text("PDFsphere")
                        .font(.largeTitle.weight(.black))
                    Text("Next-generation PDF platform")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.red)
                    TextField("Server URL", text: $serverURL)
                        .textFieldStyle(.roundedBorder)
                        .keyboardType(.URL)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                        .padding(.horizontal)
                    Button("Open Free Online Workspace") {
                        activeURL = URL(string: "\(serverURL.trimmingCharacters(in: CharacterSet(charactersIn: "/")))/workspace")
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(.red)
                    Button("Open Admin App") {
                        activeURL = URL(string: "\(serverURL.trimmingCharacters(in: CharacterSet(charactersIn: "/")))/admin")
                    }
                    .buttonStyle(.bordered)
                }
                .padding()
            }
        }
    }
}
