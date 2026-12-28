import Cocoa

// Compile together with VisionCapture.swift and AutoObserver.swift. Synthetic
// values only: no desktop enumeration, permission prompts, or network calls.
@main struct VisionPolicyTest {
    static func main() throws {
        let options = Data(#"{"enabled":true,"apps":["com.openai.codex","com.apple.Safari"],"interval":60}"#.utf8)
        let p = try JSONDecoder().decode(VisionPolicy.self,from:options)
        precondition(p.delay(afterChange:true,sinceAttempt:40) == 5)
        precondition(p.delay(afterChange:true,sinceAttempt:2) == 14)
        precondition(p.delay(afterChange:false,sinceAttempt:180) == 0)
        var longer=p
        longer.settleSeconds=23
        precondition(longer.delay(afterChange:true,sinceAttempt:2) == 23)
        precondition(longer.delay(afterChange:false,sinceAttempt:180) == 0)
        precondition(p.allows("com.openai.codex"))
        precondition(p.allows("com.apple.Safari"))
        precondition(!p.allows("com.microsoft.Word"))
        let broad = VisionPolicy(enabled:true,apps:["com.Apple.safari"],interval:60,exclude:true)
        precondition(!broad.allows("com.apple.Safari") && broad.allows("com.microsoft.Word"))
        precondition(!broad.allows("com.apple.Passwords"))
        precondition(!VisionPolicy(enabled:false,apps:p.apps,interval:60).allows("com.openai.codex"))
        precondition(!VisionPolicy(enabled:true,apps:nil,interval:60).allows("com.openai.codex"))
        precondition(!VisionPolicy.safeTitle("Private Browsing — papers"))
        precondition(!VisionPolicy.safeTitle("身份验证码"))
        precondition(!VisionPolicy.safeTitle("Project — .env.production"))
        precondition(VisionPolicy.safeTitle("演示文稿.pptx"))
        precondition(VisionPolicy.size(CGRect(x:0,y:0,width:450,height:300)) == nil)
        let size = VisionPolicy.size(CGRect(x:0,y:0,width:2880,height:1800))
        precondition(size?.0 == 1440 && size?.1 == 900)
        let large=VisionPolicy.size(CGRect(x:0,y:0,width:1920,height:1200),maxWidth:2880)
        precondition(large?.0 == 2880 && large?.1 == 1800)
        let tall=VisionPolicy.size(CGRect(x:0,y:0,width:900,height:1200),maxWidth:960)
        precondition(tall?.0 == 480 && tall?.1 == 640)
        print("PASS native vision allowlist, sensitive titles and scaling")
    }
}
