//
//  ConfirmLinkTests.swift
//  Lineup BuilderTests
//
//  Which links the app takes as "confirm your email".
//

import XCTest
@testable import Lineup_Builder

@MainActor
final class ConfirmLinkTests: XCTestCase {

    func testASignUpConfirmationGivesItsToken() {
        for s in ["https://app.stackthelineup.com/auth/confirm?token_hash=pkce_abc123&type=email",
                  "https://APP.stackthelineup.com/auth/confirm/?type=email&token_hash=pkce_abc123",
                  "stackthelineup://auth/confirm?token_hash=pkce_abc123&type=email"] {
            XCTAssertEqual(ConfirmLink.tokenHash(from: URL(string: s)!), "pkce_abc123", s)
        }
    }

    func testEverythingElseIsLeftAlone() {
        for s in ["https://app.stackthelineup.com/auth/confirm?token_hash=abc&type=recovery",
                  "https://app.stackthelineup.com/auth/confirm?token_hash=abc&type=invite",
                  "https://app.stackthelineup.com/auth/confirm?token_hash=abc&type=email_change",
                  "https://app.stackthelineup.com/auth/confirm?token_hash=abc",
                  "https://app.stackthelineup.com/auth/confirm?type=email",
                  "https://app.stackthelineup.com/auth/confirm?token_hash=&type=email",
                  "https://app.stackthelineup.com/join/abc?token_hash=abc&type=email",
                  "https://evil.example.com/auth/confirm?token_hash=abc&type=email",
                  "http://app.stackthelineup.com/auth/confirm?token_hash=abc&type=email",
                  "stackthelineup://lineup",
                  "file:///tmp/Cubs.stlteam"] {
            XCTAssertNil(ConfirmLink.tokenHash(from: URL(string: s)!), s)
        }
    }

    func testAnInviteLinkIsNotAConfirmation() {
        XCTAssertNil(ConfirmLink.tokenHash(from: InviteLink.url(token: String(repeating: "ab12", count: 16))))
    }
}
