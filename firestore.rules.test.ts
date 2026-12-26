import fs from 'node:fs'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'

/**
 * Real Firestore Emulator Security Rules Verification Suite (Phase 2.2)
 *
 * Executes actual authenticated and unauthenticated Firestore operations against
 * firestore.rules inside the Firebase Local Emulator Suite.
 *
 * Run via:
 *   firebase emulators:exec --only firestore --project demo-travelmate "npm run test:rules:emulator"
 *
 * Note: Requires Java (OpenJDK 11+) to start the Firestore Emulator.
 */

const PROJECT_ID = 'demo-travelmate'
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules')

function userCtx(env: RulesTestEnvironment, uid: string, emailVerified = true, provider = 'google.com') {
  return env.authenticatedContext(uid, {
    email: `${uid}@example.com`,
    email_verified: emailVerified,
    firebase: { sign_in_provider: provider },
  })
}

describe('TravelMate Firestore Security Rules (Emulator Suite)', () => {
  let testEnv: RulesTestEnvironment

  before(async () => {
    const rules = fs.readFileSync(RULES_PATH, 'utf8')
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules,
        host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1',
        port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080),
      },
    })
  })

  beforeEach(async () => {
    await testEnv.clearFirestore()
  })

  after(async () => {
    if (testEnv) {
      await testEnv.cleanup()
    }
  })

  async function seedUser(uid: string, opts?: { discoverable?: boolean }) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      const now = Timestamp.fromDate(new Date('2026-12-01T00:00:00Z'))
      await setDoc(doc(db, 'users', uid), {
        uid,
        fullName: `User ${uid}`,
        username: `${uid}_handle`,
        bio: 'Traveler',
        createdAt: now,
        updatedAt: now,
      })
      await setDoc(doc(db, 'users', uid, 'private', 'info'), {
        uid,
        email: `${uid}@example.com`,
        emailVerified: true,
        providerId: 'google.com',
        createdAt: now,
        updatedAt: now,
      })
      await setDoc(doc(db, 'travelerDirectory', uid), {
        uid,
        fullName: `User ${uid}`,
        username: `${uid}_handle`,
        usernameLower: `${uid}_handle`.toLowerCase(),
        fullNameLower: `user ${uid}`.toLowerCase(),
        isDiscoverable: opts?.discoverable ?? true,
        createdAt: now,
        updatedAt: now,
      })
    })
  }

  async function seedChat(chatId: string, p1Uid: string, p2Uid: string) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      const now = Timestamp.fromDate(new Date('2026-12-01T00:00:00Z'))
      await setDoc(doc(db, 'chats', chatId), {
        id: chatId,
        participantUids: [p1Uid, p2Uid],
        p1Uid,
        p1Name: `User ${p1Uid}`,
        p1Username: `${p1Uid}_handle`,
        p2Uid,
        p2Name: `User ${p2Uid}`,
        p2Username: `${p2Uid}_handle`,
        lastMessageText: '',
        lastMessageType: 'text',
        lastSenderUid: '',
        lastMessageAt: now,
        unreadBy: [],
        createdAt: now,
        updatedAt: now,
      })
    })
  }

  async function seedBlock(blockerUid: string, blockedUid: string) {
    const [p1Uid, p2Uid] = blockerUid < blockedUid ? [blockerUid, blockedUid] : [blockedUid, blockerUid]
    const edgeId = `blk_${p1Uid}_${p2Uid}`
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      const now = Timestamp.fromDate(new Date('2026-12-01T00:00:00Z'))
      await setDoc(doc(db, 'users', blockerUid, 'blocked', blockedUid), {
        ownerUid: blockerUid,
        blockedUid,
        createdAt: now,
      })
      await setDoc(doc(db, 'blockEdges', edgeId), {
        id: edgeId,
        p1Uid,
        p2Uid,
        blockedBy: [blockerUid],
        updatedAt: now,
      })
    })
  }

  async function seedPublicPost(itemId: string, authorUid: string, likesCount = 0) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      const now = Timestamp.fromDate(new Date('2026-12-01T00:00:00Z'))
      await setDoc(doc(db, 'sharedFeed', itemId), {
        id: itemId,
        itemType: 'post',
        authorUid,
        authorName: `User ${authorUid}`,
        authorUsername: `${authorUid}_handle`,
        audience: 'Public',
        allowedFriendUids: [],
        location: 'Leh Ladakh',
        mediaUrls: [],
        likesCount,
        allowComments: true,
        createdAt: now,
        updatedAt: now,
      })
    })
  }

  async function seedComment(itemId: string, commentId: string, authorUid: string, likesCount = 0) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      const now = Timestamp.fromDate(new Date('2026-12-01T00:00:00Z'))
      await setDoc(doc(db, 'sharedFeed', itemId, 'comments', commentId), {
        id: commentId,
        itemId,
        authorUid,
        authorName: `User ${authorUid}`,
        authorUsername: `${authorUid}_handle`,
        text: 'Great trip!',
        likesCount,
        createdAt: now,
        updatedAt: now,
      })
    })
  }

  const VALID_OFFER_SDP =
    'v=0\r\no=- 100001 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
  const VALID_AUDIO_ANSWER_SDP =
    'v=0\r\no=- 200001 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
  const VALID_VIDEO_ANSWER_SDP =
    'v=0\r\no=- 200002 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n'

  async function seedCall(
    callId: string,
    chatId: string,
    callerUid: string,
    calleeUid: string,
    status = 'ringing',
    extra?: { answerSdp?: string }
  ) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      const now = Timestamp.fromDate(new Date('2026-12-01T00:00:00Z'))
      const docData: Record<string, any> = {
        id: callId,
        chatId,
        callerUid,
        callerName: `User ${callerUid}`,
        callerUsername: `${callerUid}_handle`,
        calleeUid,
        calleeName: `User ${calleeUid}`,
        calleeUsername: `${calleeUid}_handle`,
        mode: 'video',
        status,
        offerSdp: VALID_OFFER_SDP,
        createdAt: now,
        updatedAt: now,
      }
      if (extra?.answerSdp !== undefined) {
        docData.answerSdp = extra.answerSdp
      }
      await setDoc(doc(db, 'calls', callId), docData)
    })
  }

  it('1. private user profile access (owner allowed, peer/unauth/anon denied, list denied)', async () => {
    await seedUser('alice')
    await seedUser('bob')
    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()
    const unauthDb = testEnv.unauthenticatedContext().firestore()
    const anonDb = testEnv.authenticatedContext('anon_1', {
      firebase: { sign_in_provider: 'anonymous' },
    }).firestore()

    await assertSucceeds(getDoc(doc(aliceDb, 'users', 'alice')))
    await assertSucceeds(getDoc(doc(aliceDb, 'users', 'alice', 'private', 'info')))
    await assertFails(getDoc(doc(bobDb, 'users', 'alice')))
    await assertFails(getDoc(doc(bobDb, 'users', 'alice', 'private', 'info')))
    await assertFails(getDoc(doc(unauthDb, 'users', 'alice')))
    await assertFails(getDoc(doc(anonDb, 'users', 'alice')))
    await assertFails(getDocs(collection(aliceDb, 'users')))
    await assertFails(getDocs(collection(bobDb, 'emailLookup')))
  })

  it('2. unauthorized profile modification (owner valid allowed, cross-user/shadow field/forged timestamp denied)', async () => {
    await seedUser('alice')
    await seedUser('bob')
    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()

    await assertSucceeds(
      updateDoc(doc(aliceDb, 'users', 'alice'), {
        bio: 'Updated bio',
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(bobDb, 'users', 'alice'), {
        bio: 'Hacked',
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(aliceDb, 'users', 'alice'), {
        isAdmin: true,
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(aliceDb, 'users', 'alice'), {
        bio: 'Backdated',
        updatedAt: Timestamp.fromDate(new Date('2020-01-01T00:00:00Z')),
      })
    )
    await assertFails(
      updateDoc(doc(aliceDb, 'users', 'alice', 'private', 'info'), {
        permissionLocation: 'bypass_all',
        updatedAt: serverTimestamp(),
      })
    )
  })

  it('3. block creation and removal (atomic owner batch allowed, self-block/peer read/list denied)', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedUser('eve')
    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()
    const eveDb = userCtx(testEnv, 'eve').firestore()

    // Atomic block batch succeeds
    const blockBatch = writeBatch(aliceDb)
    blockBatch.set(doc(aliceDb, 'users', 'alice', 'blocked', 'bob'), {
      ownerUid: 'alice',
      blockedUid: 'bob',
      createdAt: serverTimestamp(),
    })
    blockBatch.set(doc(aliceDb, 'blockEdges', 'blk_alice_bob'), {
      id: 'blk_alice_bob',
      p1Uid: 'alice',
      p2Uid: 'bob',
      blockedBy: ['alice'],
      updatedAt: serverTimestamp(),
    })
    await assertSucceeds(blockBatch.commit())

    // Private block list cannot be read or listed by anyone else
    await assertSucceeds(getDoc(doc(aliceDb, 'users', 'alice', 'blocked', 'bob')))
    await assertSucceeds(getDocs(collection(aliceDb, 'users', 'alice', 'blocked')))
    await assertFails(getDoc(doc(bobDb, 'users', 'alice', 'blocked', 'bob')))
    await assertFails(getDocs(collection(eveDb, 'users', 'alice', 'blocked')))

    // Self-block denied
    await assertFails(
      setDoc(doc(aliceDb, 'users', 'alice', 'blocked', 'alice'), {
        ownerUid: 'alice',
        blockedUid: 'alice',
        createdAt: serverTimestamp(),
      })
    )

    // Atomic unblock batch succeeds
    const unblockBatch = writeBatch(aliceDb)
    unblockBatch.delete(doc(aliceDb, 'users', 'alice', 'blocked', 'bob'))
    unblockBatch.delete(doc(aliceDb, 'blockEdges', 'blk_alice_bob'))
    await assertSucceeds(unblockBatch.commit())
  })

  it('4. reciprocal block-edge integrity (blocked user cannot clear blocker entry; third party denied)', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedUser('eve')
    await seedBlock('alice', 'bob')

    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()
    const eveDb = userCtx(testEnv, 'eve').firestore()

    // Pair participants can get; third party cannot get or list
    await assertSucceeds(getDoc(doc(aliceDb, 'blockEdges', 'blk_alice_bob')))
    await assertSucceeds(getDoc(doc(bobDb, 'blockEdges', 'blk_alice_bob')))
    await assertFails(getDoc(doc(eveDb, 'blockEdges', 'blk_alice_bob')))
    await assertFails(getDocs(collection(eveDb, 'blockEdges')))

    // Bob cannot delete or remove Alice from blockedBy
    await assertFails(deleteDoc(doc(bobDb, 'blockEdges', 'blk_alice_bob')))
    await assertFails(
      updateDoc(doc(bobDb, 'blockEdges', 'blk_alice_bob'), {
        blockedBy: ['bob'],
        updatedAt: serverTimestamp(),
      })
    )

    // Bob CAN add his own reciprocal block while preserving Alice's entry
    const recipBatch = writeBatch(bobDb)
    recipBatch.set(doc(bobDb, 'users', 'bob', 'blocked', 'alice'), {
      ownerUid: 'bob',
      blockedUid: 'alice',
      createdAt: serverTimestamp(),
    })
    recipBatch.update(doc(bobDb, 'blockEdges', 'blk_alice_bob'), {
      blockedBy: ['alice', 'bob'],
      updatedAt: serverTimestamp(),
    })
    await assertSucceeds(recipBatch.commit())

    // Alice removing her block must keep Bob's entry intact (cannot delete edge)
    await assertFails(deleteDoc(doc(aliceDb, 'blockEdges', 'blk_alice_bob')))
  })

  it('5. messaging between blocked users denied (unblocked pair allowed)', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedChat('chat_alice_bob', 'alice', 'bob')

    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()

    await assertSucceeds(
      setDoc(doc(aliceDb, 'chats', 'chat_alice_bob', 'messages', 'msg_ok'), {
        id: 'msg_ok',
        chatId: 'chat_alice_bob',
        senderUid: 'alice',
        senderName: 'User alice',
        senderUsername: 'alice_handle',
        msgType: 'text',
        text: 'Hello before block',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    )

    await seedBlock('alice', 'bob')

    // Neither blocked nor blocker may send messages on existing thread
    await assertFails(
      setDoc(doc(bobDb, 'chats', 'chat_alice_bob', 'messages', 'msg_blk_1'), {
        id: 'msg_blk_1',
        chatId: 'chat_alice_bob',
        senderUid: 'bob',
        senderName: 'User bob',
        senderUsername: 'bob_handle',
        msgType: 'text',
        text: 'Bypass attempt',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      setDoc(doc(aliceDb, 'chats', 'chat_alice_bob', 'messages', 'msg_blk_2'), {
        id: 'msg_blk_2',
        chatId: 'chat_alice_bob',
        senderUid: 'alice',
        senderName: 'User alice',
        senderUsername: 'alice_handle',
        msgType: 'text',
        text: 'Reverse bypass',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    )
  })

  it('6. call creation between blocked users denied, answerSdp forbidden on create, and requires existing chat membership', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedChat('chat_alice_bob', 'alice', 'bob')
    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()

    // Missing chatId rejected
    await assertFails(
      setDoc(doc(aliceDb, 'calls', 'call_no_chat'), {
        id: 'call_no_chat',
        chatId: 'chat_missing',
        callerUid: 'alice',
        callerName: 'User alice',
        callerUsername: 'alice_handle',
        calleeUid: 'bob',
        calleeName: 'User bob',
        calleeUsername: 'bob_handle',
        mode: 'video',
        status: 'ringing',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    )

    // Pre-populated answerSdp on create rejected
    await assertFails(
      setDoc(doc(aliceDb, 'calls', 'call_with_answer'), {
        id: 'call_with_answer',
        chatId: 'chat_alice_bob',
        callerUid: 'alice',
        callerName: 'User alice',
        callerUsername: 'alice_handle',
        calleeUid: 'bob',
        calleeName: 'User bob',
        calleeUsername: 'bob_handle',
        mode: 'video',
        status: 'ringing',
        offerSdp: 'v=0-offer',
        answerSdp: 'v=0-forged-answer',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    )

    // Legitimate call succeeds before block
    await assertSucceeds(
      setDoc(doc(aliceDb, 'calls', 'call_ok'), {
        id: 'call_ok',
        chatId: 'chat_alice_bob',
        callerUid: 'alice',
        callerName: 'User alice',
        callerUsername: 'alice_handle',
        calleeUid: 'bob',
        calleeName: 'User bob',
        calleeUsername: 'bob_handle',
        mode: 'video',
        status: 'ringing',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    )

    await seedBlock('alice', 'bob')

    // Blocked call creation denied
    await assertFails(
      setDoc(doc(bobDb, 'calls', 'call_blocked'), {
        id: 'call_blocked',
        chatId: 'chat_alice_bob',
        callerUid: 'bob',
        callerName: 'User bob',
        callerUsername: 'bob_handle',
        calleeUid: 'alice',
        calleeName: 'User alice',
        calleeUsername: 'alice_handle',
        mode: 'video',
        status: 'ringing',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    )
  })

  it('7. unauthorized call updates denied (outsider, immutable identity fields, cross-SDP overwrite)', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedUser('eve')
    await seedChat('chat_alice_bob', 'alice', 'bob')
    await seedCall('call_1', 'chat_alice_bob', 'alice', 'bob', 'ringing')

    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()
    const eveDb = userCtx(testEnv, 'eve').firestore()

    await assertFails(getDoc(doc(eveDb, 'calls', 'call_1')))
    await assertFails(
      updateDoc(doc(eveDb, 'calls', 'call_1'), {
        status: 'ended',
        updatedAt: serverTimestamp(),
      })
    )
    // Immutable identity fields cannot be modified
    await assertFails(
      updateDoc(doc(aliceDb, 'calls', 'call_1'), {
        callerName: 'Spoofed Caller',
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(bobDb, 'calls', 'call_1'), {
        calleeUsername: 'spoofed_handle',
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(aliceDb, 'calls', 'call_1'), {
        mode: 'audio',
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(aliceDb, 'calls', 'call_1'), {
        callerAvatarUrl: 'https://evil.example/a.png',
        updatedAt: serverTimestamp(),
      })
    )
    // Caller cannot write answerSdp; callee cannot write offerSdp
    await assertFails(
      updateDoc(doc(aliceDb, 'calls', 'call_1'), {
        status: 'active',
        answerSdp: VALID_VIDEO_ANSWER_SDP,
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(bobDb, 'calls', 'call_1'), {
        offerSdp: VALID_OFFER_SDP,
        updatedAt: serverTimestamp(),
      })
    )
    // ringing -> active without answerSdp denied
    await assertFails(
      updateDoc(doc(bobDb, 'calls', 'call_1'), {
        status: 'active',
        updatedAt: serverTimestamp(),
      })
    )
    // ringing -> active with empty, malformed, missing m=, or oversized answerSdp denied
    for (const badSdp of [
      '',
      '          ',
      'not-a-valid-sdp',
      'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n',
      `v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=${'x'.repeat(24050)}\r\n`,
    ]) {
      await assertFails(
        updateDoc(doc(bobDb, 'calls', 'call_1'), {
          status: 'active',
          answerSdp: badSdp,
          updatedAt: serverTimestamp(),
        })
      )
    }
    // Callee answering video call with valid answerSdp succeeds
    await assertSucceeds(
      updateDoc(doc(bobDb, 'calls', 'call_1'), {
        status: 'active',
        answerSdp: VALID_VIDEO_ANSWER_SDP,
        updatedAt: serverTimestamp(),
      })
    )
    // Callee answering audio call with valid answerSdp succeeds
    await seedCall('call_audio_ok', 'chat_alice_bob', 'alice', 'bob', 'ringing')
    await assertSucceeds(
      updateDoc(doc(bobDb, 'calls', 'call_audio_ok'), {
        status: 'active',
        answerSdp: VALID_AUDIO_ANSWER_SDP,
        updatedAt: serverTimestamp(),
      })
    )
    // Pre-seeded answerSdp on a ringing call cannot be replaced or reassigned
    await seedCall('call_dup_ans', 'chat_alice_bob', 'alice', 'bob', 'ringing', {
      answerSdp: VALID_AUDIO_ANSWER_SDP,
    })
    await assertFails(
      updateDoc(doc(bobDb, 'calls', 'call_dup_ans'), {
        status: 'active',
        answerSdp: VALID_VIDEO_ANSWER_SDP,
        updatedAt: serverTimestamp(),
      })
    )
  })

  it('8. explicit call state transition matrix enforced (every permitted & forbidden edge + terminal ICE denial)', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedUser('eve')
    await seedChat('chat_alice_bob', 'alice', 'bob')

    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()

    // --- From ringing ---
    await seedCall('c_ring_reoffer', 'chat_alice_bob', 'alice', 'bob', 'ringing')
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'calls', 'c_ring_reoffer'), {
        status: 'ringing',
        offerSdp: 'v=0-offer-v2',
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(bobDb, 'calls', 'c_ring_reoffer'), {
        status: 'ringing',
        offerSdp: 'v=0-spoof',
        updatedAt: serverTimestamp(),
      })
    )
    // Caller cannot accept (ringing->active) or decline (ringing->declined)
    await assertFails(
      updateDoc(doc(aliceDb, 'calls', 'c_ring_reoffer'), {
        status: 'active',
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(aliceDb, 'calls', 'c_ring_reoffer'), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      })
    )
    // Callee cannot mark missed (ringing->missed)
    await assertFails(
      updateDoc(doc(bobDb, 'calls', 'c_ring_reoffer'), {
        status: 'missed',
        updatedAt: serverTimestamp(),
      })
    )
    // Caller CAN mark missed
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'calls', 'c_ring_reoffer'), {
        status: 'missed',
        updatedAt: serverTimestamp(),
      })
    )

    // Callee CAN decline from ringing
    await seedCall('c_ring_decline', 'chat_alice_bob', 'alice', 'bob', 'ringing')
    await assertSucceeds(
      updateDoc(doc(bobDb, 'calls', 'c_ring_decline'), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      })
    )

    // Both caller and callee CAN end from ringing
    await seedCall('c_ring_end_a', 'chat_alice_bob', 'alice', 'bob', 'ringing')
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'calls', 'c_ring_end_a'), {
        status: 'ended',
        updatedAt: serverTimestamp(),
      })
    )
    await seedCall('c_ring_end_b', 'chat_alice_bob', 'alice', 'bob', 'ringing')
    await assertSucceeds(
      updateDoc(doc(bobDb, 'calls', 'c_ring_end_b'), {
        status: 'ended',
        updatedAt: serverTimestamp(),
      })
    )

    // --- From active ---
    await seedCall('c_active_a', 'chat_alice_bob', 'alice', 'bob', 'active')
    await seedCall('c_active_b', 'chat_alice_bob', 'alice', 'bob', 'active')
    for (const forbiddenStatus of ['ringing', 'declined', 'missed', 'active']) {
      await assertFails(
        updateDoc(doc(aliceDb, 'calls', 'c_active_a'), {
          status: forbiddenStatus,
          updatedAt: serverTimestamp(),
        })
      )
      await assertFails(
        updateDoc(doc(bobDb, 'calls', 'c_active_a'), {
          status: forbiddenStatus,
          updatedAt: serverTimestamp(),
        })
      )
    }
    // Mid-call SDP tampering denied
    await assertFails(
      updateDoc(doc(aliceDb, 'calls', 'c_active_a'), {
        offerSdp: 're-offer-mid-call',
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(bobDb, 'calls', 'c_active_a'), {
        answerSdp: 're-answer-mid-call',
        updatedAt: serverTimestamp(),
      })
    )
    // ICE candidate allowed during active
    await assertSucceeds(
      setDoc(doc(aliceDb, 'calls', 'c_active_a', 'callerCandidates', 'ice_ok'), {
        id: 'ice_ok',
        senderUid: 'alice',
        candidate: 'candidate:1 1 udp 2122260223 192.0.2.1 54400 typ host',
        createdAt: serverTimestamp(),
      })
    )
    // Both caller and callee CAN transition active->ended
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'calls', 'c_active_a'), {
        status: 'ended',
        updatedAt: serverTimestamp(),
      })
    )
    await assertSucceeds(
      updateDoc(doc(bobDb, 'calls', 'c_active_b'), {
        status: 'ended',
        updatedAt: serverTimestamp(),
      })
    )

    // --- From terminal states ('ended', 'declined', 'missed') ---
    for (const term of ['ended', 'declined', 'missed'] as const) {
      const termId = `c_term_${term}`
      await seedCall(termId, 'chat_alice_bob', 'alice', 'bob', term)
      for (const nextStatus of ['ringing', 'active', 'ended', 'declined', 'missed'] as const) {
        await assertFails(
          updateDoc(doc(aliceDb, 'calls', termId), {
            status: nextStatus,
            updatedAt: serverTimestamp(),
          })
        )
        await assertFails(
          updateDoc(doc(bobDb, 'calls', termId), {
            status: nextStatus,
            updatedAt: serverTimestamp(),
          })
        )
      }
      // ICE writes denied after terminal state
      await assertFails(
        setDoc(doc(aliceDb, 'calls', termId, 'callerCandidates', 'ice_after'), {
          id: 'ice_after',
          senderUid: 'alice',
          candidate: 'candidate:late',
          createdAt: serverTimestamp(),
        })
      )
      await assertFails(
        setDoc(doc(bobDb, 'calls', termId, 'calleeCandidates', 'ice_after'), {
          id: 'ice_after',
          senderUid: 'bob',
          candidate: 'candidate:late',
          createdAt: serverTimestamp(),
        })
      )
    }
  })

  it('9. unauthorized chat membership changes denied', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedUser('eve')
    await seedChat('chat_alice_bob', 'alice', 'bob')

    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const eveDb = userCtx(testEnv, 'eve').firestore()

    await assertFails(getDoc(doc(eveDb, 'chats', 'chat_alice_bob')))
    await assertFails(
      updateDoc(doc(aliceDb, 'chats', 'chat_alice_bob'), {
        participantUids: ['alice', 'eve'],
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(aliceDb, 'chats', 'chat_alice_bob'), {
        p2Uid: 'eve',
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(deleteDoc(doc(aliceDb, 'chats', 'chat_alice_bob')))
  })

  it('10. post and comment like creation succeeds atomically and enforces liker privacy', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedPublicPost('post_1', 'alice', 0)
    await seedComment('post_1', 'cmt_1', 'alice', 0)

    const bobDb = userCtx(testEnv, 'bob').firestore()
    const aliceDb = userCtx(testEnv, 'alice').firestore()

    // Atomic post like succeeds
    const postLike = writeBatch(bobDb)
    postLike.set(doc(bobDb, 'sharedFeed', 'post_1', 'likes', 'bob'), {
      uid: 'bob',
      itemId: 'post_1',
      createdAt: serverTimestamp(),
    })
    postLike.update(doc(bobDb, 'sharedFeed', 'post_1'), {
      likesCount: 1,
      updatedAt: serverTimestamp(),
    })
    await assertSucceeds(postLike.commit())

    // Atomic comment like succeeds
    const cmtLike = writeBatch(bobDb)
    cmtLike.set(doc(bobDb, 'sharedFeed', 'post_1', 'comments', 'cmt_1', 'likes', 'bob'), {
      uid: 'bob',
      itemId: 'post_1',
      commentId: 'cmt_1',
      createdAt: serverTimestamp(),
    })
    cmtLike.update(doc(bobDb, 'sharedFeed', 'post_1', 'comments', 'cmt_1'), {
      likesCount: 1,
      updatedAt: serverTimestamp(),
    })
    await assertSucceeds(cmtLike.commit())

    // Liker privacy: Bob can read own receipt; Alice CANNOT list likers or read Bob's receipt
    await assertSucceeds(getDoc(doc(bobDb, 'sharedFeed', 'post_1', 'likes', 'bob')))
    await assertFails(getDoc(doc(aliceDb, 'sharedFeed', 'post_1', 'likes', 'bob')))
    await assertFails(getDocs(collection(aliceDb, 'sharedFeed', 'post_1', 'likes')))
    await assertFails(getDocs(collection(aliceDb, 'sharedFeed', 'post_1', 'comments', 'cmt_1', 'likes')))
  })

  it('11. duplicate like attempts denied', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedPublicPost('post_dup', 'alice', 0)
    const bobDb = userCtx(testEnv, 'bob').firestore()

    const first = writeBatch(bobDb)
    first.set(doc(bobDb, 'sharedFeed', 'post_dup', 'likes', 'bob'), {
      uid: 'bob',
      itemId: 'post_dup',
      createdAt: serverTimestamp(),
    })
    first.update(doc(bobDb, 'sharedFeed', 'post_dup'), {
      likesCount: 1,
      updatedAt: serverTimestamp(),
    })
    await assertSucceeds(first.commit())

    const duplicate = writeBatch(bobDb)
    duplicate.set(doc(bobDb, 'sharedFeed', 'post_dup', 'likes', 'bob'), {
      uid: 'bob',
      itemId: 'post_dup',
      createdAt: serverTimestamp(),
    })
    duplicate.update(doc(bobDb, 'sharedFeed', 'post_dup'), {
      likesCount: 2,
      updatedAt: serverTimestamp(),
    })
    await assertFails(duplicate.commit())
  })

  it('12. forged like UID attempts denied', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedUser('eve')
    await seedPublicPost('post_forge', 'alice', 0)
    const bobDb = userCtx(testEnv, 'bob').firestore()

    const forged = writeBatch(bobDb)
    forged.set(doc(bobDb, 'sharedFeed', 'post_forge', 'likes', 'eve'), {
      uid: 'eve',
      itemId: 'post_forge',
      createdAt: serverTimestamp(),
    })
    forged.update(doc(bobDb, 'sharedFeed', 'post_forge'), {
      likesCount: 1,
      updatedAt: serverTimestamp(),
    })
    await assertFails(forged.commit())
  })

  it('13. direct likesCount manipulation denied (both author and viewer)', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedPublicPost('post_cnt', 'alice', 0)
    await seedComment('post_cnt', 'cmt_cnt', 'alice', 0)

    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()

    await assertFails(
      updateDoc(doc(aliceDb, 'sharedFeed', 'post_cnt'), {
        likesCount: 999,
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(bobDb, 'sharedFeed', 'post_cnt'), {
        likesCount: 1,
        updatedAt: serverTimestamp(),
      })
    )
    await assertFails(
      updateDoc(doc(bobDb, 'sharedFeed', 'post_cnt', 'comments', 'cmt_cnt'), {
        likesCount: 5,
        updatedAt: serverTimestamp(),
      })
    )
  })

  it('14. unauthorized like deletion denied (owner atomic unlike allowed)', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedPublicPost('post_del', 'alice', 0)
    const bobDb = userCtx(testEnv, 'bob').firestore()
    const aliceDb = userCtx(testEnv, 'alice').firestore()

    const likeBatch = writeBatch(bobDb)
    likeBatch.set(doc(bobDb, 'sharedFeed', 'post_del', 'likes', 'bob'), {
      uid: 'bob',
      itemId: 'post_del',
      createdAt: serverTimestamp(),
    })
    likeBatch.update(doc(bobDb, 'sharedFeed', 'post_del'), {
      likesCount: 1,
      updatedAt: serverTimestamp(),
    })
    await assertSucceeds(likeBatch.commit())

    // Alice cannot remove Bob's like receipt
    await assertFails(deleteDoc(doc(aliceDb, 'sharedFeed', 'post_del', 'likes', 'bob')))
    // Standalone delete without decrementing likesCount denied
    await assertFails(deleteDoc(doc(bobDb, 'sharedFeed', 'post_del', 'likes', 'bob')))

    // Atomic owner unlike succeeds
    const unlikeBatch = writeBatch(bobDb)
    unlikeBatch.delete(doc(bobDb, 'sharedFeed', 'post_del', 'likes', 'bob'))
    unlikeBatch.update(doc(bobDb, 'sharedFeed', 'post_del'), {
      likesCount: 0,
      updatedAt: serverTimestamp(),
    })
    await assertSucceeds(unlikeBatch.commit())
  })

  it('15. story creation by nonexistent users denied (existing user allowed, image/video duration rules enforced)', async () => {
    await seedUser('alice')
    const ghostDb = userCtx(testEnv, 'ghost_no_doc').firestore()
    const aliceDb = userCtx(testEnv, 'alice').firestore()

    const storyPayload = (
      uid: string,
      opts?: { id?: string; mediaType?: 'image' | 'video'; durationMs?: unknown }
    ) => ({
      id: opts?.id ?? `story_${uid}`,
      ownerUid: uid,
      ownerName: `User ${uid}`,
      ownerUsername: `${uid}_handle`,
      audience: 'Public',
      allowedFriendUids: [],
      mediaType: opts?.mediaType ?? 'image',
      durationMs: opts?.durationMs ?? (opts?.mediaType === 'video' ? 30000 : 20000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })

    // Nonexistent user profile denied even with valid image duration (20000ms)
    await assertFails(
      setDoc(
        doc(ghostDb, 'stories', 'story_ghost_no_doc'),
        storyPayload('ghost_no_doc', { mediaType: 'image', durationMs: 20000 })
      )
    )

    // Existing user allowed with valid image durations (PHOTO_STORY_DURATION_MS=20000 .. max=300000)
    await assertSucceeds(
      setDoc(
        doc(aliceDb, 'stories', 'story_alice'),
        storyPayload('alice', { id: 'story_alice', mediaType: 'image', durationMs: 20000 })
      )
    )
    await assertSucceeds(
      setDoc(
        doc(aliceDb, 'stories', 'story_img_max'),
        storyPayload('alice', { id: 'story_img_max', mediaType: 'image', durationMs: 300000 })
      )
    )

    // Existing user allowed with valid video durations (VIDEO_STORY_DURATION_MS=30000 .. max=300000)
    await assertSucceeds(
      setDoc(
        doc(aliceDb, 'stories', 'story_vid_default'),
        storyPayload('alice', { id: 'story_vid_default', mediaType: 'video', durationMs: 30000 })
      )
    )
    await assertSucceeds(
      setDoc(
        doc(aliceDb, 'stories', 'story_vid_max'),
        storyPayload('alice', { id: 'story_vid_max', mediaType: 'video', durationMs: 300000 })
      )
    )

    // Invalid image durations denied (<20000, >300000, non-number)
    for (const [idx, badDuration] of [5000, 19999, 300001, '20000'].entries()) {
      await assertFails(
        setDoc(
          doc(aliceDb, 'stories', `story_img_bad_${idx}`),
          storyPayload('alice', { id: `story_img_bad_${idx}`, mediaType: 'image', durationMs: badDuration })
        )
      )
    }

    // Invalid video durations denied (<20000, >300000)
    for (const [idx, badDuration] of [19999, 300001].entries()) {
      await assertFails(
        setDoc(
          doc(aliceDb, 'stories', `story_vid_bad_${idx}`),
          storyPayload('alice', { id: `story_vid_bad_${idx}`, mediaType: 'video', durationMs: badDuration })
        )
      )
    }
  })

  it('16. report submission allowed for valid Phase 3.1 reports; self-report, spoofed reporter, invalid category, oversized payload, and unauth denied', async () => {
    await seedUser('alice')
    await seedUser('bob')
    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const anonDb = testEnv.unauthenticatedContext().firestore()

    // Valid Phase 3.1 report with pending status, comment target, and structured metadata
    await assertSucceeds(
      setDoc(doc(aliceDb, 'reports', 'rpt_valid_comment'), {
        id: 'rpt_valid_comment',
        reporterUid: 'alice',
        targetUid: 'bob',
        targetId: 'cmt_99',
        reason: 'dangerous_travel_info',
        details: 'Unsafe route guidance',
        contextType: 'comment',
        contextId: 'post_12',
        evidenceRef: 'post:post_12/comment:cmt_99',
        severity: 'normal',
        caseRef: 'CASE-20261223-ABCDEF12',
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    )

    // All 10 standardized categories permitted
    const categories = [
      'harassment',
      'hate_discrimination',
      'sexual_inappropriate',
      'scam_fraud',
      'spam',
      'impersonation',
      'dangerous_travel_info',
      'threats_violence',
      'privacy_violation',
      'other',
    ]
    for (const [idx, reason] of categories.entries()) {
      await assertSucceeds(
        setDoc(doc(aliceDb, 'reports', `rpt_cat_${idx}`), {
          id: `rpt_cat_${idx}`,
          reporterUid: 'alice',
          targetUid: 'bob',
          reason,
          contextType: 'post',
          contextId: `post_${idx}`,
          status: 'pending',
          createdAt: serverTimestamp(),
        })
      )
    }

    // Legacy 'open' status still tolerated for backward compatibility during rollout
    await assertSucceeds(
      setDoc(doc(aliceDb, 'reports', 'rpt_legacy_open'), {
        id: 'rpt_legacy_open',
        reporterUid: 'alice',
        targetUid: 'bob',
        reason: 'harassment',
        details: 'Abusive message',
        contextType: 'message',
        contextId: 'msg_1',
        status: 'open',
        createdAt: serverTimestamp(),
      })
    )

    // Unauthenticated denied
    await assertFails(
      setDoc(doc(anonDb, 'reports', 'rpt_unauth'), {
        id: 'rpt_unauth',
        reporterUid: 'alice',
        targetUid: 'bob',
        reason: 'spam',
        contextType: 'user',
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    )
    // Self-report denied
    await assertFails(
      setDoc(doc(aliceDb, 'reports', 'rpt_self'), {
        id: 'rpt_self',
        reporterUid: 'alice',
        targetUid: 'alice',
        reason: 'spam',
        contextType: 'user',
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    )
    // Forged reporterUid denied
    await assertFails(
      setDoc(doc(aliceDb, 'reports', 'rpt_spoof'), {
        id: 'rpt_spoof',
        reporterUid: 'bob',
        targetUid: 'alice',
        reason: 'spam',
        contextType: 'user',
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    )
    // Invalid category denied
    await assertFails(
      setDoc(doc(aliceDb, 'reports', 'rpt_bad_cat'), {
        id: 'rpt_bad_cat',
        reporterUid: 'alice',
        targetUid: 'bob',
        reason: 'made_up_reason',
        contextType: 'user',
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    )
    // Oversized details denied (> 1000 chars)
    await assertFails(
      setDoc(doc(aliceDb, 'reports', 'rpt_oversize'), {
        id: 'rpt_oversize',
        reporterUid: 'alice',
        targetUid: 'bob',
        reason: 'other',
        details: 'x'.repeat(1001),
        contextType: 'user',
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    )
    // Freeform whitespace/private content in evidenceRef denied
    await assertFails(
      setDoc(doc(aliceDb, 'reports', 'rpt_bad_evidence'), {
        id: 'rpt_bad_evidence',
        reporterUid: 'alice',
        targetUid: 'bob',
        reason: 'harassment',
        contextType: 'message',
        evidenceRef: 'private message body leaked here',
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    )
    // Attempting to submit with escalated/actioned status denied
    await assertFails(
      setDoc(doc(aliceDb, 'reports', 'rpt_bad_status'), {
        id: 'rpt_bad_status',
        reporterUid: 'alice',
        targetUid: 'bob',
        reason: 'spam',
        contextType: 'user',
        status: 'actioned',
        createdAt: serverTimestamp(),
      })
    )
  })

  it('17. unauthorized report reading, editing, and deletion strictly denied', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      await setDoc(doc(db, 'reports', 'rpt_1'), {
        id: 'rpt_1',
        reporterUid: 'alice',
        targetUid: 'bob',
        reason: 'scam_fraud',
        contextType: 'user',
        status: 'pending',
        createdAt: Timestamp.fromDate(new Date('2026-12-01T00:00:00Z')),
      })
    })

    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()

    await assertFails(getDoc(doc(aliceDb, 'reports', 'rpt_1')))
    await assertFails(getDocs(collection(aliceDb, 'reports')))
    await assertFails(getDoc(doc(bobDb, 'reports', 'rpt_1')))
    await assertFails(
      updateDoc(doc(aliceDb, 'reports', 'rpt_1'), { status: 'dismissed' })
    )
    await assertFails(deleteDoc(doc(aliceDb, 'reports', 'rpt_1')))
  })

  it('18. private documents, non-discoverable profileMedia, and default-deny collections restricted', async () => {
    await seedUser('alice', { discoverable: false })
    await seedUser('bob', { discoverable: true })
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      const now = Timestamp.fromDate(new Date('2026-12-01T00:00:00Z'))
      await setDoc(doc(db, 'profileMedia', 'alice'), {
        uid: 'alice',
        avatarData: 'data:image/jpeg;base64,/9j/',
        createdAt: now,
        updatedAt: now,
      })
      await setDoc(doc(db, 'arbitraryPrivateCollection', 'secret_1'), { secret: true })
    })

    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()

    await assertSucceeds(getDoc(doc(aliceDb, 'profileMedia', 'alice')))
    await assertFails(getDoc(doc(bobDb, 'profileMedia', 'alice')))
    await assertFails(getDocs(collection(bobDb, 'profileMedia')))
    await assertFails(getDoc(doc(bobDb, 'arbitraryPrivateCollection', 'secret_1')))
    await assertFails(getDoc(doc(aliceDb, 'arbitraryPrivateCollection', 'secret_1')))
  })

  it('19. direct client deletion of /calls and ICE candidates denied for caller, callee, and outsider', async () => {
    await seedUser('alice')
    await seedUser('bob')
    await seedUser('eve')
    await seedChat('chat_alice_bob', 'alice', 'bob')
    await seedCall('c_del_ring', 'chat_alice_bob', 'alice', 'bob', 'ringing')
    await seedCall('c_del_active', 'chat_alice_bob', 'alice', 'bob', 'active', {
      answerSdp: VALID_VIDEO_ANSWER_SDP,
    })
    await seedCall('c_del_ended', 'chat_alice_bob', 'alice', 'bob', 'ended', {
      answerSdp: VALID_VIDEO_ANSWER_SDP,
    })
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      const now = Timestamp.fromDate(new Date('2026-12-01T00:00:00Z'))
      await setDoc(doc(db, 'calls', 'c_del_active', 'callerCandidates', 'ice_1'), {
        id: 'ice_1',
        senderUid: 'alice',
        candidate: 'candidate:1 1 udp 2122260223 192.0.2.1 54400 typ host',
        createdAt: now,
      })
      await setDoc(doc(db, 'calls', 'c_del_active', 'calleeCandidates', 'ice_2'), {
        id: 'ice_2',
        senderUid: 'bob',
        candidate: 'candidate:2 1 udp 2122260223 192.0.2.2 54400 typ host',
        createdAt: now,
      })
    })

    const aliceDb = userCtx(testEnv, 'alice').firestore()
    const bobDb = userCtx(testEnv, 'bob').firestore()
    const eveDb = userCtx(testEnv, 'eve').firestore()

    for (const id of ['c_del_ring', 'c_del_active', 'c_del_ended']) {
      await assertFails(deleteDoc(doc(aliceDb, 'calls', id)))
      await assertFails(deleteDoc(doc(bobDb, 'calls', id)))
      await assertFails(deleteDoc(doc(eveDb, 'calls', id)))
    }
    await assertFails(deleteDoc(doc(aliceDb, 'calls', 'c_del_active', 'callerCandidates', 'ice_1')))
    await assertFails(deleteDoc(doc(bobDb, 'calls', 'c_del_active', 'calleeCandidates', 'ice_2')))
    await assertFails(deleteDoc(doc(eveDb, 'calls', 'c_del_active', 'callerCandidates', 'ice_1')))

    // Normal call termination via state transition still succeeds
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'calls', 'c_del_active'), {
        status: 'ended',
        updatedAt: serverTimestamp(),
      })
    )
  })
})
