import React, { createContext, useContext, useEffect, useState, type FormEvent } from 'react';
import { 
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  type User as FirebaseUser
} from 'firebase/auth';
import { 
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  getDoc,
  addDoc,
  updateDoc,
  setDoc,
  deleteDoc,
  doc,
  Timestamp
} from 'firebase/firestore';
import { auth, db } from './firebase';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import './App.css';
// ============================================================================
// TYPES
// ============================================================================

type UserRole = 'admin' | 'coach' | 'parent' | 'player';

// 1. TEAMS collection
interface Team {
  id: string;
  teamCode: string; // e.g., "ABC123"
  name: string;
  sport: string;
  createdAt: Date;
  createdBy: string; // admin who created the team
  wins?: number;
  losses?: number;
  ties?: number;
}

// 2. USERS collection
interface User {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  teamIds: string[]; // array of team IDs the user belongs to
  createdAt: Date;
  // Player-specific fields (only if role is 'player')
  jerseyNumber?: string;
  position?: string;
  linkedPlayerIds?: string[]; // For parents
  linkedParentIds?: string[]; // For players
}

interface Event {
  id: string;
  title: string;
  type: 'game' | 'practice' | 'other';
  date: Date;
  endDate?: Date;
  location: string;
  description?: string;
  teamId: string;
  createdBy: string;
  createdAt: Date;
  reminderSent?: boolean;  // Add this field
  reminderSentAt?: Date;   // Add this field
  gameResult?: 'win' | 'loss' | 'tie';
  teamScore?: number;
  opponentScore?: number;
  resultReportedBy?: string;
  resultReportedAt?: Date;
}

interface Availability {
  id: string;
  eventId: string;
  userId: string;
  playerId?: string;
  status: 'available' | 'unavailable' | 'maybe';
  updatedAt: Date;
}

interface Invitation {
  id: string;
  teamId: string;
  playerEmail: string;
  parentEmails: string[];
  invitedBy: string;
  invitedAt: Date;
  status: 'pending' | 'accepted' | 'expired';
  playerJerseyNumber?: string;
  playerPosition?: string;
}

interface Message {
  id: string;
  subject: string;
  content: string;
  senderId: string;
  senderName: string;
  recipientIds: string[];
  teamId: string;
  createdAt: Date;
  read: { [userId: string]: boolean };
}
// ============================================================================
// AUTH CONTEXT
// ============================================================================

interface AuthContextType {
  currentUser: User | null;
  firebaseUser: FirebaseUser | null;
  loading: boolean;
  signup: (email: string, password: string, displayName: string, role: UserRole) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
};

const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [loading, setLoading] = useState(true);

  const signup = async (
    email: string, 
    password: string, 
    displayName: string, 
    role: UserRole
  ) => {
    // Only allow coach, parent, player to sign up
    if (role === 'admin') {
      throw new Error('Admin accounts cannot be created through signup');
    }

    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    const user = userCredential.user;
  
    const userData: any = {
      uid: user.uid,
      email: email,
      displayName: displayName,
      role: role,
      teamIds: [], // Start with no teams
      createdAt: new Date()
    };
  
    // Add player-specific fields if role is player
    if (role === 'player') {
      userData.parentIds = [];
    }
  
    await setDoc(doc(db, 'users', user.uid), userData);
  };

  const login = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email, password);
  };

  const logout = async () => {
    await signOut(auth);
  };

  const refreshUser = async () => {
    if (firebaseUser) {
      const userDoc = await getDoc(doc(db, 'users', firebaseUser.uid));
      if (userDoc.exists()) {
        setCurrentUser(userDoc.data() as User);
      }
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        const userDoc = await getDoc(doc(db, 'users', user.uid));
        if (userDoc.exists()) {
          setCurrentUser(userDoc.data() as User);
        }
      } else {
        setCurrentUser(null);
      }
      setLoading(false);
    });

    return unsubscribe;
  }, []);

  const value = {
    currentUser,
    firebaseUser,
    loading,
    signup,
    login,
    logout,
    refreshUser
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
// ============================================================================
// LOGIN COMPONENT
// ============================================================================

const Login: React.FC = () => {
  const [isSignup, setIsSignup] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('player');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [inviteId, setInviteId] = useState<string | null>(null);

  useEffect(() => {
    // Check for invite parameter in URL
    const params = new URLSearchParams(window.location.search);
    const invite = params.get('invite');
    if (invite) {
      setInviteId(invite);
    }
  }, []);

  const { login, signup } = useAuth();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (isSignup) {
        await signup(email, password, displayName, role);
      } else {
        await login(email, password);
      }

      // After successful signup/login, process invitation
      if (inviteId) {
        await processInvitation(inviteId);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const processInvitation = async (invitationId: string) => {
    try {
      const inviteDoc = await getDoc(doc(db, 'invitations', invitationId));
      
      if (!inviteDoc.exists()) {
        console.error('Invitation not found');
        return;
      }

      const inviteData = inviteDoc.data();
      const currentUserEmail = email.toLowerCase().trim();

      // Determine if user is player or parent
      const isPlayer = inviteData.playerEmail === currentUserEmail;
      const isParent = inviteData.parentEmails.includes(currentUserEmail);

      if (!isPlayer && !isParent) {
        console.error('Email does not match invitation');
        return;
      }

      // Get the current user
      const userQuery = query(
        collection(db, 'users'),
        where('email', '==', currentUserEmail)
      );
      const userSnapshot = await getDocs(userQuery);
      
      if (userSnapshot.empty) return;
      
      const currentUser = userSnapshot.docs[0];
      const userId = currentUser.id;

      if (isPlayer) {
        // Add player to team
        const memberData: any = {
          teamId: inviteData.teamId,
          userId: userId,
          role: 'player',
          joinedAt: Timestamp.now()
        };

        if (inviteData.playerJerseyNumber) {
          memberData.jerseyNumber = inviteData.playerJerseyNumber;
        }
        if (inviteData.playerPosition) {
          memberData.position = inviteData.playerPosition;
        }

        await addDoc(collection(db, 'team_members'), memberData);

        // Update user's teamIds
        await updateDoc(doc(db, 'users', userId), {
          teamIds: [...(currentUser.data().teamIds || []), inviteData.teamId]
        });

        // Link parents (will be done when parents accept)
        // Store player ID in invitation for parent linking
        await updateDoc(doc(db, 'invitations', invitationId), {
          playerId: userId
        });
      }

      if (isParent) {
        // Add parent to team
        await addDoc(collection(db, 'team_members'), {
          teamId: inviteData.teamId,
          userId: userId,
          role: 'parent',
          joinedAt: Timestamp.now()
        });

        // Update user's teamIds
        await updateDoc(doc(db, 'users', userId), {
          teamIds: [...(currentUser.data().teamIds || []), inviteData.teamId]
        });

        // Link to player if player has already joined
        if (inviteData.playerId) {
          // Add parent to player's linkedParentIds
          const playerDoc = await getDoc(doc(db, 'users', inviteData.playerId));
          if (playerDoc.exists()) {
            await updateDoc(doc(db, 'users', inviteData.playerId), {
              linkedParentIds: [...(playerDoc.data().linkedParentIds || []), userId]
            });
          }

          // Add player to parent's linkedPlayerIds
          await updateDoc(doc(db, 'users', userId), {
            linkedPlayerIds: [...(currentUser.data().linkedPlayerIds || []), inviteData.playerId]
          });
        }
      }

      // Mark invitation as accepted
      await updateDoc(doc(db, 'invitations', invitationId), {
        status: 'accepted'
      });

      // Clear invite from URL
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (error) {
      console.error('Error processing invitation:', error);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <h1>Gator Sports</h1>
          <p>Team management made simple</p>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          {error && <div className="error-message">{error}</div>}

          {isSignup && (
            <>
              <div className="form-group">
                <label htmlFor="displayName">Full Name</label>
                <input
                  id="displayName"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  placeholder="Enter your full name"
                />
              </div>

              <div className="form-group">
                <label htmlFor="role">Role</label>
                <select
                  id="role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  required
                >
                  <option value="player">Player</option>
                  <option value="parent">Parent</option>
                  <option value="coach">Coach</option>
                </select>
              </div>
            </>
          )}

          <div className="form-group">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="your@email.com"
            />
          </div>

          <div className="form-group">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="••••••••"
            />
          </div>

          <button type="submit" className="auth-button" disabled={loading}>
            {loading ? 'Please wait...' : isSignup ? 'Create Account' : 'Sign In'}
          </button>
        </form>

        <div className="auth-toggle">
          {isSignup ? 'Already have an account? ' : "Don't have an account? "}
          <button onClick={() => setIsSignup(!isSignup)} className="toggle-link">
            {isSignup ? 'Sign In' : 'Sign Up'}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// TEAM SELECTOR COMPONENT (Landing Page with Tabs)
// ============================================================================

const TeamSelector: React.FC<{ onTeamSelect: (teamId: string) => void }> = ({ onTeamSelect }) => {
  const { currentUser, logout, refreshUser } = useAuth();
  const [teams, setTeams] = useState<Team[]>([]);
  const [showCreateTeam, setShowCreateTeam] = useState(false);
  const [showJoinTeam, setShowJoinTeam] = useState(false);
  const [loading, setLoading] = useState(true);
  
  // Tab state
  const [activeTab, setActiveTab] = useState<'teams' | 'records'>('teams');
  
  // Records state
  const [allTeams, setAllTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [teamMessages, setTeamMessages] = useState<Message[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [messagesLoading, setMessagesLoading] = useState(false);

  // Create team state
  const [newTeam, setNewTeam] = useState({
    name: '',
    sport: ''
  });

  // Join team state
  const [teamCode, setTeamCode] = useState('');
  const [joinTeamRole, setJoinTeamRole] = useState<UserRole>(currentUser?.role || 'player');
  const [jerseyNumber, setJerseyNumber] = useState('');
  const [position, setPosition] = useState('');

  const [recordsTeamUsers, setRecordsTeamUsers] = useState<{ [teamId: string]: User[] }>({});
  const [expandedMessageId, setExpandedMessageId] = useState<string | null>(null);

  const [error, setError] = useState('');

  useEffect(() => {
    fetchUserTeams();
    if (currentUser?.role === 'admin') {
      fetchAllAdminTeams();
    }
  }, [currentUser]);

  useEffect(() => {
    if (selectedTeamId && activeTab === 'records') {
      fetchTeamMessages(selectedTeamId);
    }
  }, [selectedTeamId, activeTab]);

  useEffect(() => {
    if (selectedTeamId && activeTab === 'records') {
      fetchTeamMessages(selectedTeamId);
      fetchTeamUsersForRecords(selectedTeamId);
    }
  }, [selectedTeamId, activeTab]);

  const fetchUserTeams = async () => {
    if (!currentUser) return;

    try {
      const teamMembersRef = collection(db, 'team_members');
      
      const membershipsQuery = query(
        teamMembersRef,
        where('userId', '==', currentUser.uid)
      );
      
      const membershipsSnapshot = await getDocs(membershipsQuery);
      const teamIds = membershipsSnapshot.docs.map(doc => doc.data().teamId);

      if (teamIds.length === 0) {
        setTeams([]);
        setLoading(false);
        return;
      }

      const teamPromises = teamIds.map(teamId => getDoc(doc(db, 'teams', teamId)));
      const teamDocs = await Promise.all(teamPromises);
      
      const userTeams = teamDocs
        .filter(doc => doc.exists())
        .map(doc => ({
          id: doc.id,
          ...doc.data(),
          createdAt: doc.data()?.createdAt?.toDate()
        })) as Team[];

      setTeams(userTeams);
    } catch (error) {
      console.error('Error fetching teams:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchAllAdminTeams = async () => {
    if (!currentUser) return;

    try {
      const teamMembersRef = collection(db, 'team_members');
      const adminQuery = query(
        teamMembersRef,
        where('userId', '==', currentUser.uid),
        where('role', '==', 'admin')
      );

      const membershipsSnapshot = await getDocs(adminQuery);
      const teamIds = membershipsSnapshot.docs.map(doc => doc.data().teamId);

      if (teamIds.length === 0) {
        setAllTeams([]);
        return;
      }

      const teamPromises = teamIds.map(teamId => getDoc(doc(db, 'teams', teamId)));
      const teamDocs = await Promise.all(teamPromises);
      
      const adminTeams = teamDocs
        .filter(doc => doc.exists())
        .map(doc => ({
          id: doc.id,
          ...doc.data(),
          createdAt: doc.data()?.createdAt?.toDate()
        })) as Team[];

      setAllTeams(adminTeams);
    } catch (error) {
      console.error('Error fetching admin teams:', error);
    }
  };

  const fetchTeamMessages = async (teamId: string) => {
    setMessagesLoading(true);
    try {
      const messagesRef = collection(db, 'messages');
      const q = query(
        messagesRef,
        where('teamId', '==', teamId),
        orderBy('createdAt', 'desc')
      );

      const snapshot = await getDocs(q);
      const messages = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        createdAt: doc.data().createdAt.toDate()
      })) as Message[];

      setTeamMessages(messages);
    } catch (error) {
      console.error('Error fetching team messages:', error);
    } finally {
      setMessagesLoading(false);
    }
  };

  const fetchTeamUsersForRecords = async (teamId: string) => {
    try {
      const teamMembersRef = collection(db, 'team_members');
      const membersQuery = query(
        teamMembersRef,
        where('teamId', '==', teamId)
      );

      const membersSnapshot = await getDocs(membersQuery);
      const userIds = membersSnapshot.docs.map(doc => doc.data().userId);

      const userPromises = userIds.map(userId => 
        getDoc(doc(db, 'users', userId))
      );
      const userDocs = await Promise.all(userPromises);
      
      const users = userDocs
        .map(userDoc => {
          if (userDoc.exists()) {
            return userDoc.data() as User;
          }
          return null;
        })
        .filter(user => user !== null) as User[];

      setRecordsTeamUsers(prev => ({
        ...prev,
        [teamId]: users
      }));
    } catch (error) {
      console.error('Error fetching team users for records:', error);
    }
  };

  const getRecipientNames = (recipientIds: string[], teamId: string, expanded: boolean = false) => {
    const users = recordsTeamUsers[teamId] || [];
    const recipients = recipientIds
      .map(id => users.find(u => u.uid === id)?.displayName)
      .filter(Boolean);
    
    if (recipients.length === 0) return 'Unknown recipients';
    
    if (!expanded && recipients.length > 3) {
      const shown = recipients.slice(0, 3).join(', ');
      const remaining = recipients.length - 3;
      return `${shown} +${remaining} more`;
    }
    
    return recipients.join(', ');
  };

  const generateTeamCode = () => {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const numbers = '0123456789';
    
    let code = '';
    for (let i = 0; i < 3; i++) {
      code += letters.charAt(Math.floor(Math.random() * letters.length));
    }
    for (let i = 0; i < 3; i++) {
      code += numbers.charAt(Math.floor(Math.random() * numbers.length));
    }
    
    return code;
  };

  

  const handleCreateTeam = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    setError('');

    try {
      const teamCode = generateTeamCode();
      
      const teamsRef = collection(db, 'teams');
      const codeQuery = query(teamsRef, where('teamCode', '==', teamCode));
      const existingTeam = await getDocs(codeQuery);
      
      if (!existingTeam.empty) {
        return handleCreateTeam(e);
      }

      const teamDoc = await addDoc(collection(db, 'teams'), {
        teamCode: teamCode,
        name: newTeam.name,
        sport: newTeam.sport,
        createdAt: Timestamp.now(),
        createdBy: currentUser.uid,
        wins: 0,
        losses: 0,
        ties: 0
      });

      // Create team member record - no jersey/position for admin
      await addDoc(collection(db, 'team_members'), {
        teamId: teamDoc.id,
        userId: currentUser.uid,
        role: 'admin',
        joinedAt: Timestamp.now()
        // Explicitly NOT including jerseyNumber or position
      });

      await updateDoc(doc(db, 'users', currentUser.uid), {
        teamIds: [...(currentUser.teamIds || []), teamDoc.id]
      });

      setNewTeam({ name: '', sport: '' });
      setShowCreateTeam(false);
      await refreshUser();
      fetchUserTeams();
      fetchAllAdminTeams();
    } catch (error) {
      console.error('Error creating team:', error);
      setError('Failed to create team. Please try again.');
    }
  };

  const handleJoinTeam = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    setError('');

    try {
      const teamsRef = collection(db, 'teams');
      const codeQuery = query(teamsRef, where('teamCode', '==', teamCode.toUpperCase()));
      const teamSnapshot = await getDocs(codeQuery);

      if (teamSnapshot.empty) {
        setError('Invalid team code. Please check and try again.');
        return;
      }

      const teamDoc = teamSnapshot.docs[0];
      const teamId = teamDoc.id;

      const teamMembersRef = collection(db, 'team_members');
      const memberQuery = query(
        teamMembersRef,
        where('teamId', '==', teamId),
        where('userId', '==', currentUser.uid)
      );
      const existingMember = await getDocs(memberQuery);

      if (!existingMember.empty) {
        setError('You are already a member of this team.');
        return;
      }

      const memberData: any = {
        teamId: teamId,
        userId: currentUser.uid,
        role: joinTeamRole,
        joinedAt: Timestamp.now()
      };

      // Only add player-specific fields if role is player AND fields are filled
      if (joinTeamRole === 'player') {
        // Only add jerseyNumber if it's not empty
        if (jerseyNumber.trim()) {
          memberData.jerseyNumber = jerseyNumber.trim();
        }
        // Only add position if it's not empty
        if (position.trim()) {
          memberData.position = position.trim();
        }
      }

      await addDoc(collection(db, 'team_members'), memberData);

      await updateDoc(doc(db, 'users', currentUser.uid), {
        teamIds: [...(currentUser.teamIds || []), teamId]
      });

      onTeamSelect(teamId);
    } catch (error) {
      console.error('Error joining team:', error);
      setError('Failed to join team. Please try again.');
    }
  };

  const formatDate = (date: Date) => {
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  };

  const getTeamById = (teamId: string | null) => {
    return allTeams.find(t => t.id === teamId);
  };

  return (
    <div className="app-layout">
      {/* Mobile Header */}
      <div className="mobile-header">
        <div className="mobile-header-left">
          <span className="mobile-header-title">My Teams</span>
        </div>
        <button onClick={logout} className="mobile-logout-btn">
          Sign Out
        </button>
      </div>

      {/* Desktop Navigation */}
      <nav className="navigation">
        <div className="nav-brand">
          <h2>Gator Sports</h2>
          <span className="user-badge">{currentUser?.role}</span>
        </div>

        <div className="nav-links">
          {/* Empty for team selector page */}
        </div>

        <div className="nav-user">
          <div className="user-info">
            <span className="user-name">{currentUser?.displayName}</span>
            <span className="user-email">{currentUser?.email}</span>
          </div>
          <button onClick={logout} className="logout-button">
            Sign Out
          </button>
        </div>
      </nav>

      {/* Main Content */}
      <main className="app-main">
        <div className="team-selector-content">
          <div className="welcome-section">
            <h1>My Teams</h1>
            <p className="welcome-subtitle">
              {activeTab === 'teams' ? 'Select a team to get started' : 'View message records across your teams'}
            </p>
          </div>

          {/* Tabs (only show for admin) */}
          {currentUser?.role === 'admin' && (
            <div className="team-selector-tabs">
              <button
                className={`selector-tab ${activeTab === 'teams' ? 'active' : ''}`}
                onClick={() => setActiveTab('teams')}
              >
                My Teams
              </button>
              <button
                className={`selector-tab ${activeTab === 'records' ? 'active' : ''}`}
                onClick={() => setActiveTab('records')}
              >
                📁 Records
              </button>
            </div>
          )}

          {activeTab === 'teams' ? (
            <>
              {error && <div className="error-message">{error}</div>}

              <div className="team-actions">
                {currentUser?.role === 'admin' && (
                  <button 
                    className="create-team-button"
                    onClick={() => {
                      setShowCreateTeam(!showCreateTeam);
                      setShowJoinTeam(false);
                      setError('');
                    }}
                  >
                    {showCreateTeam ? '✕ Cancel' : '+ Create Team'}
                  </button>
                )}
                {currentUser?.role !== 'admin' && (
                  <button 
                    className="join-team-button"
                    onClick={() => {
                      setShowJoinTeam(!showJoinTeam);
                      setShowCreateTeam(false);
                      setError('');
                    }}
                  >
                    {showJoinTeam ? '✕ Cancel' : '🔗 Join Team'}
                  </button>
                )}
              </div>

              {showCreateTeam && (
                <form onSubmit={handleCreateTeam} className="team-form">
                  <h3>Create New Team</h3>
                  <div className="form-row">
                    <div className="form-group">
                      <label>Team Name</label>
                      <input
                        type="text"
                        value={newTeam.name}
                        onChange={(e) => setNewTeam({ ...newTeam, name: e.target.value })}
                        required
                        placeholder="e.g., Eagles U14"
                      />
                    </div>
                    <div className="form-group">
                      <label>Sport</label>
                      <input
                        type="text"
                        value={newTeam.sport}
                        onChange={(e) => setNewTeam({ ...newTeam, sport: e.target.value })}
                        required
                        placeholder="e.g., Soccer, Basketball"
                      />
                    </div>
                  </div>
                  <button type="submit" className="submit-button">Create Team</button>
                </form>
              )}

              {showJoinTeam && (
                <form onSubmit={handleJoinTeam} className="team-form">
                  <h3>Join a Team</h3>
                  <div className="form-row">
                    <div className="form-group">
                      <label>Team Code</label>
                      <input
                        type="text"
                        value={teamCode}
                        onChange={(e) => setTeamCode(e.target.value.toUpperCase())}
                        required
                        placeholder="e.g., ABC123"
                        maxLength={6}
                        style={{ textTransform: 'uppercase' }}
                      />
                    </div>

                    <div className="form-group">
                      <label>Your Role in this Team</label>
                      <select
                        value={joinTeamRole}
                        onChange={(e) => setJoinTeamRole(e.target.value as UserRole)}
                        required
                      >
                        <option value="player">Player</option>
                        <option value="parent">Parent</option>
                        <option value="coach">Coach</option>
                      </select>
                    </div>
                  </div>

                  {joinTeamRole === 'player' && (
                    <div className="form-row">
                      <div className="form-group">
                        <label>Jersey Number (Optional)</label>
                        <input
                          type="text"
                          value={jerseyNumber}
                          onChange={(e) => setJerseyNumber(e.target.value)}
                          placeholder="##"
                        />
                      </div>
                      <div className="form-group">
                        <label>Position (Optional)</label>
                        <input
                          type="text"
                          value={position}
                          onChange={(e) => setPosition(e.target.value)}
                          placeholder="e.g., Forward, Guard"
                        />
                      </div>
                    </div>
                  )}

                  <button type="submit" className="submit-button">Join Team</button>
                </form>
              )}

              {loading ? (
                <div className="loading-state">Loading your teams...</div>
              ) : teams.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-icon">👥</span>
                  <p>You haven't joined any teams yet</p>
                  <p className="empty-hint">
                    {currentUser?.role === 'admin' 
                      ? 'Create a team to get started!' 
                      : 'Ask your coach for a team code to join'}
                  </p>
                </div>
              ) : (
                <div className="teams-grid">
                  {teams.map(team => (
                    <div 
                      key={team.id} 
                      className="team-card"
                      onClick={() => onTeamSelect(team.id)}
                    >
                      <div className="team-card-icon">
                        {team.sport === 'Soccer' ? '⚽' :
                         team.sport === 'Basketball' ? '🏀' :
                         team.sport === 'Baseball' ? '⚾' :
                         team.sport === 'Football' ? '🏈' : '🏆'}
                      </div>
                      <div className="team-card-content">
                        <h3>{team.name}</h3>
                        <p className="team-sport">{team.sport}</p>
                        <p className="team-code">Code: {team.teamCode}</p>
                      </div>
                      <div className="team-card-arrow">→</div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            /* Records Tab Content */
            <div className="records-tab-content">
              {allTeams.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-icon">🏢</span>
                  <p>You don't manage any teams yet</p>
                </div>
              ) : (
                <div className="teams-records-layout">
                  {/* Teams Sidebar */}
                  <div className="teams-sidebar">
                    <h3 className="sidebar-title">Your Teams</h3>
                    <div className="teams-list">
                      {allTeams.map(team => (
                        <div
                          key={team.id}
                          className={`team-folder ${selectedTeamId === team.id ? 'active' : ''}`}
                          onClick={() => {
                            setSelectedTeamId(team.id);
                            setSelectedMessage(null);
                          }}
                        >
                          <span className="folder-icon">📁</span>
                          <div className="folder-info">
                            <span className="folder-name">{team.name}</span>
                            <span className="folder-sport">{team.sport}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Messages List */}
                  <div className="team-messages-section">
                    {!selectedTeamId ? (
                      <div className="no-team-selected">
                        <span className="empty-icon">📁</span>
                        <p>Select a team to view messages</p>
                      </div>
                    ) : (
                      <>
                        <div className="messages-section-header">
                          <h2>{getTeamById(selectedTeamId)?.name} - Message Records</h2>
                          <span className="message-count">{teamMessages.length} messages</span>
                        </div>

                        {messagesLoading ? (
                          <div className="loading-state">Loading messages...</div>
                        ) : teamMessages.length === 0 ? (
                          <div className="empty-state">
                            <span className="empty-icon">✉️</span>
                            <p>No messages sent in this team yet</p>
                          </div>
                        ) : (
                          <div className="records-messages-list">
                            {teamMessages.map(message => (
                              <div
                                key={message.id}
                                className={`record-message-item ${selectedMessage?.id === message.id ? 'active' : ''}`}
                                onClick={() => setSelectedMessage(message)}
                              >
                                <div className="record-message-header">
                                  <span className="record-sender">
                                    <strong>From:</strong> {message.senderName}
                                  </span>
                                  <span className="record-date">{formatDate(message.createdAt)}</span>
                                </div>
                                <div className="record-subject">{message.subject}</div>
                                <div className="record-recipients">
                                  <strong>To:</strong> {getRecipientNames(message.recipientIds, selectedTeamId, false)}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Message Detail */}
                  <div className="message-detail-section">
                    {!selectedMessage ? (
                      <div className="no-message-selected">
                        <span className="empty-icon">✉️</span>
                        <p>Select a message to view details</p>
                      </div>
                    ) : (
                      <div className="message-detail-view">
                        <div className="message-detail-header">
                          <h3>{selectedMessage.subject}</h3>
                          <span className="message-detail-date">
                            {formatDate(selectedMessage.createdAt)}
                          </span>
                        </div>

                        <div className="message-detail-meta">
                          <div className="meta-row">
                            <span className="meta-label">From:</span>
                            <span className="meta-value">{selectedMessage.senderName}</span>
                          </div>
                          <div className="meta-row">
                            <span className="meta-label">To:</span>
                            <div className="meta-value-recipients">
                              <span className="meta-recipients">
                                {getRecipientNames(
                                  selectedMessage.recipientIds, 
                                  selectedMessage.teamId,
                                  expandedMessageId === selectedMessage.id
                                )}
                              </span>
                              {selectedMessage.recipientIds.length > 3 && (
                                <button
                                  type="button"
                                  className="show-more-button"
                                  onClick={() => setExpandedMessageId(
                                    expandedMessageId === selectedMessage.id ? null : selectedMessage.id
                                  )}
                                >
                                  {expandedMessageId === selectedMessage.id ? 'Show less' : 'Show more'}
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="meta-row">
                            <span className="meta-label">Team:</span>
                            <span className="meta-value">{getTeamById(selectedMessage.teamId)?.name}</span>
                          </div>
                        </div>

                        <div className="message-detail-body">
                          <h4>Message:</h4>
                          <p>{selectedMessage.content}</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
// ============================================================================
// NAVIGATION COMPONENT
// ============================================================================

interface NavigationProps {
  currentPage: string;
  onNavigate: (page: string) => void;
  onBackToTeams: () => void;
}

interface NavigationProps {
  currentPage: string;
  onNavigate: (page: string) => void;
  onBackToTeams: () => void;
  onProfileClick: () => void;
  teamId?: string | null;
}

const Navigation: React.FC<NavigationProps> = ({ 
  currentPage, 
  onNavigate, 
  onBackToTeams, 
  onProfileClick,
  teamId 
}) => {
  const { currentUser, logout } = useAuth();
  const [teamName, setTeamName] = useState<string>('');

  useEffect(() => {
    if (teamId) {
      fetchTeamName();
    }
  }, [teamId]);

  const fetchTeamName = async () => {
    if (!teamId) return;

    try {
      const teamDoc = await getDoc(doc(db, 'teams', teamId));
      if (teamDoc.exists()) {
        setTeamName(teamDoc.data().name);
      }
    } catch (error) {
      console.error('Error fetching team name:', error);
    }
  };

  const navItems = [
    { id: 'home', label: 'Home', icon: '🏠' },
    { id: 'schedule', label: 'Schedule', icon: '📅' },
    { id: 'roster', label: 'Roster', icon: '👥' },
    { id: 'messages', label: 'Messages', icon: '✉️' }
  ];

  return (
    <nav className="navigation">
      <div className="nav-brand">
        <h2>{teamName || 'Gator Sports'}</h2>
        <span className="user-badge">{currentUser?.role}</span>
      </div>

      <button onClick={onBackToTeams} className="back-to-teams-button">
        ← Back to Teams
      </button>

      <div className="nav-links">
        {navItems.map(item => (
          <button
            key={item.id}
            className={`nav-link ${currentPage === item.id ? 'active' : ''}`}
            onClick={() => onNavigate(item.id)}
          >
            <span className="nav-icon">{item.icon}</span>
            <span className="nav-label">{item.label}</span>
          </button>
        ))}
      </div>

      <div className="nav-user">
        <div 
          className="user-info clickable-user-info"
          onClick={onProfileClick}
        >
          <span className="user-name">{currentUser?.displayName}</span>
          <span className="user-email">{currentUser?.email}</span>
        </div>
        <button onClick={logout} className="logout-button">
          Sign Out
        </button>
      </div>
    </nav>
  );
};

// ============================================================================
// TEAMS/RECORDS COMPONENT (Admin Only)
// ============================================================================

const TeamsRecords: React.FC = () => {
  const { currentUser } = useAuth();
  const [allTeams, setAllTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [teamMessages, setTeamMessages] = useState<Message[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);

  useEffect(() => {
    fetchAllTeams();
  }, [currentUser]);

  useEffect(() => {
    if (selectedTeamId) {
      fetchTeamMessages(selectedTeamId);
    }
  }, [selectedTeamId]);

  const fetchAllTeams = async () => {
    if (!currentUser) return;

    try {
      // Get all teams where user is admin
      const teamMembersRef = collection(db, 'team_members');
      const adminQuery = query(
        teamMembersRef,
        where('userId', '==', currentUser.uid),
        where('role', '==', 'admin')
      );

      const membershipsSnapshot = await getDocs(adminQuery);
      const teamIds = membershipsSnapshot.docs.map(doc => doc.data().teamId);

      if (teamIds.length === 0) {
        setAllTeams([]);
        setLoading(false);
        return;
      }

      // Fetch all teams
      const teamPromises = teamIds.map(teamId => getDoc(doc(db, 'teams', teamId)));
      const teamDocs = await Promise.all(teamPromises);
      
      const teams = teamDocs
        .filter(doc => doc.exists())
        .map(doc => ({
          id: doc.id,
          ...doc.data(),
          createdAt: doc.data()?.createdAt?.toDate()
        })) as Team[];

      setAllTeams(teams);
    } catch (error) {
      console.error('Error fetching teams:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchTeamMessages = async (teamId: string) => {
    setMessagesLoading(true);
    try {
      const messagesRef = collection(db, 'messages');
      const q = query(
        messagesRef,
        where('teamId', '==', teamId),
        orderBy('createdAt', 'desc')
      );

      const snapshot = await getDocs(q);
      const messages = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        createdAt: doc.data().createdAt.toDate()
      })) as Message[];

      setTeamMessages(messages);
    } catch (error) {
      console.error('Error fetching team messages:', error);
    } finally {
      setMessagesLoading(false);
    }
  };

  const formatDate = (date: Date) => {
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  };

  const getTeamById = (teamId: string | null) => {
    return allTeams.find(t => t.id === teamId);
  };

  return (
    <div className="teams-records-container">
      <div className="teams-records-header">
        <h1>Team Records</h1>
        <p className="subtitle">View all messages across your teams</p>
      </div>

      {loading ? (
        <div className="loading-state">Loading teams...</div>
      ) : allTeams.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">🏢</span>
          <p>You don't manage any teams yet</p>
        </div>
      ) : (
        <div className="teams-records-layout">
          {/* Teams Sidebar */}
          <div className="teams-sidebar">
            <h3 className="sidebar-title">Your Teams</h3>
            <div className="teams-list">
              {allTeams.map(team => (
                <div
                  key={team.id}
                  className={`team-folder ${selectedTeamId === team.id ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedTeamId(team.id);
                    setSelectedMessage(null);
                  }}
                >
                  <span className="folder-icon">📁</span>
                  <div className="folder-info">
                    <span className="folder-name">{team.name}</span>
                    <span className="folder-sport">{team.sport}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Messages List */}
          <div className="team-messages-section">
            {!selectedTeamId ? (
              <div className="no-team-selected">
                <span className="empty-icon">📁</span>
                <p>Select a team to view messages</p>
              </div>
            ) : (
              <>
                <div className="messages-section-header">
                  <h2>{getTeamById(selectedTeamId)?.name} - Message Records</h2>
                  <span className="message-count">{teamMessages.length} messages</span>
                </div>

                {messagesLoading ? (
                  <div className="loading-state">Loading messages...</div>
                ) : teamMessages.length === 0 ? (
                  <div className="empty-state">
                    <span className="empty-icon">✉️</span>
                    <p>No messages sent in this team yet</p>
                  </div>
                ) : (
                  <div className="records-messages-list">
                    {teamMessages.map(message => (
                      <div
                        key={message.id}
                        className={`record-message-item ${selectedMessage?.id === message.id ? 'active' : ''}`}
                        onClick={() => setSelectedMessage(message)}
                      >
                        <div className="record-message-header">
                          <span className="record-sender">
                            <strong>From:</strong> {message.senderName}
                          </span>
                          <span className="record-date">{formatDate(message.createdAt)}</span>
                        </div>
                        <div className="record-subject">{message.subject}</div>
                        <div className="record-recipients">
                          <strong>To:</strong> {message.recipientIds.length} recipient
                          {message.recipientIds.length !== 1 ? 's' : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Message Detail */}
          <div className="message-detail-section">
            {!selectedMessage ? (
              <div className="no-message-selected">
                <span className="empty-icon">✉️</span>
                <p>Select a message to view details</p>
              </div>
            ) : (
              <div className="message-detail-view">
                <div className="message-detail-header">
                  <h3>{selectedMessage.subject}</h3>
                  <span className="message-detail-date">
                    {formatDate(selectedMessage.createdAt)}
                  </span>
                </div>

                <div className="message-detail-meta">
                  <div className="meta-row">
                    <span className="meta-label">From:</span>
                    <span className="meta-value">{selectedMessage.senderName}</span>
                  </div>
                  <div className="meta-row">
                    <span className="meta-label">To:</span>
                    <span className="meta-value">
                      {selectedMessage.recipientIds.length} recipient
                      {selectedMessage.recipientIds.length !== 1 ? 's' : ''}
                    </span>
                  </div>
                  <div className="meta-row">
                    <span className="meta-label">Team:</span>
                    <span className="meta-value">{getTeamById(selectedMessage.teamId)?.name}</span>
                  </div>
                </div>

                <div className="message-detail-body">
                  <h4>Message:</h4>
                  <p>{selectedMessage.content}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// PROFILE COMPONENT
// ============================================================================

// ============================================================================
// PROFILE COMPONENT
// ============================================================================

const Profile: React.FC<{ onClose: () => void; teamId: string }> = ({ onClose, teamId }) => {
  const { currentUser, refreshUser } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [currentTeam, setCurrentTeam] = useState<Team | null>(null);
  const [teamMemberId, setTeamMemberId] = useState<string | null>(null);
  const [teamMemberData, setTeamMemberData] = useState<{
    jerseyNumber?: string;
    position?: string;
  }>({});

  const [editData, setEditData] = useState({
    displayName: currentUser?.displayName || '',
    email: currentUser?.email || '',
    jerseyNumber: '',
    position: ''
  });

  useEffect(() => {
    if (teamId && currentUser) {
      fetchTeamInfo();
      fetchTeamMemberInfo();
    }
  }, [teamId, currentUser]);

  const fetchTeamInfo = async () => {
    if (!teamId) return;

    try {
      const teamDoc = await getDoc(doc(db, 'teams', teamId));
      if (teamDoc.exists()) {
        setCurrentTeam({
          id: teamDoc.id,
          ...teamDoc.data(),
          createdAt: teamDoc.data().createdAt?.toDate()
        } as Team);
      }
    } catch (error) {
      console.error('Error fetching team:', error);
    }
  };

  const fetchTeamMemberInfo = async () => {
    if (!teamId || !currentUser) return;

    try {
      const teamMembersRef = collection(db, 'team_members');
      const q = query(
        teamMembersRef,
        where('teamId', '==', teamId),
        where('userId', '==', currentUser.uid)
      );

      const snapshot = await getDocs(q);
      if (!snapshot.empty) {
        const memberDoc = snapshot.docs[0];
        setTeamMemberId(memberDoc.id);
        const data = memberDoc.data();
        
        // Explicitly handle undefined/missing fields
        const jerseyNumber = data.jerseyNumber !== undefined ? data.jerseyNumber : '';
        const position = data.position !== undefined ? data.position : '';
        
        setTeamMemberData({
          jerseyNumber: jerseyNumber,
          position: position
        });
        setEditData(prev => ({
          ...prev,
          jerseyNumber: jerseyNumber,
          position: position
        }));
      } else {
        // No team member record found - set empty defaults
        setTeamMemberData({
          jerseyNumber: '',
          position: ''
        });
        setEditData(prev => ({
          ...prev,
          jerseyNumber: '',
          position: ''
        }));
      }
    } catch (error) {
      console.error('Error fetching team member info:', error);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      // Update user document - display name
      await updateDoc(doc(db, 'users', currentUser.uid), {
        displayName: editData.displayName
      });

      // Update team_members document if user is a player and has team membership
      if (currentUser.role === 'player' && teamMemberId) {
        await updateDoc(doc(db, 'team_members', teamMemberId), {
          jerseyNumber: editData.jerseyNumber,
          position: editData.position
        });
        setTeamMemberData({
          jerseyNumber: editData.jerseyNumber,
          position: editData.position
        });
      }

      // Refresh user data
      await refreshUser();

      setSuccess('Profile updated successfully!');
      setIsEditing(false);

      // Clear success message after 3 seconds
      setTimeout(() => setSuccess(''), 3000);
    } catch (err: any) {
      console.error('Error updating profile:', err);
      setError(err.message || 'Failed to update profile');
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    setEditData({
      displayName: currentUser?.displayName || '',
      email: currentUser?.email || '',
      jerseyNumber: teamMemberData.jerseyNumber || '',
      position: teamMemberData.position || ''
    });
    setIsEditing(false);
    setError('');
  };

  if (!currentUser) return null;

  return (
    <div className="profile-container">
      <div className="profile-header">
        <div className="profile-header-left">
          <button onClick={onClose} className="back-button">
            ← Back
          </button>
          <h1>Profile</h1>
        </div>
        {!isEditing && (
          <button 
            className="edit-profile-button"
            onClick={() => setIsEditing(true)}
          >
            ✏️ Edit Profile
          </button>
        )}
      </div>

      {error && <div className="error-message">{error}</div>}
      {success && <div className="success-message">{success}</div>}

      <div className="profile-content">
        <div className="profile-card">
          <div className="profile-avatar-section">
            <div className="profile-avatar-large">
              {currentUser.displayName.charAt(0).toUpperCase()}
            </div>
            <div className="profile-role-badge-large">
              {currentUser.role}
            </div>
          </div>

          {!isEditing ? (
            <div className="profile-info-view">
              <div className="profile-section">
                <h3>Personal Information</h3>
                <div className="info-grid">
                  <div className="info-item">
                    <span className="info-label">Full Name</span>
                    <span className="info-value">{currentUser.displayName}</span>
                  </div>
                  <div className="info-item">
                    <span className="info-label">Email</span>
                    <span className="info-value">{currentUser.email}</span>
                  </div>
                  <div className="info-item">
                    <span className="info-label">Role</span>
                    <span className="info-value capitalize">{currentUser.role}</span>
                  </div>
                </div>
              </div>

              {currentUser.role === 'player' && currentTeam && (
                <div className="profile-section">
                  <h3>Player Information - {currentTeam.name}</h3>
                  <div className="info-grid">
                    <div className="info-item">
                      <span className="info-label">Jersey Number</span>
                      <span className="info-value">
                        {teamMemberData.jerseyNumber || 'Not set'}
                      </span>
                    </div>
                    <div className="info-item">
                      <span className="info-label">Position</span>
                      <span className="info-value">
                        {teamMemberData.position || 'Not set'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSave} className="profile-edit-form">
              <div className="profile-section">
                <h3>Edit Information</h3>
                
                <div className="form-group">
                  <label>Full Name</label>
                  <input
                    type="text"
                    value={editData.displayName}
                    onChange={(e) => setEditData({ ...editData, displayName: e.target.value })}
                    required
                    placeholder="Your full name"
                  />
                </div>

                <div className="form-group">
                  <label>Email</label>
                  <input
                    type="email"
                    value={editData.email}
                    disabled
                    className="disabled-input"
                  />
                  <small className="input-hint">Email cannot be changed</small>
                </div>

                {currentUser.role === 'player' && currentTeam && (
                  <>
                    <div className="form-divider">
                      <h4>Player Info for {currentTeam.name}</h4>
                    </div>

                    <div className="form-row">
                      <div className="form-group">
                        <label>Jersey Number</label>
                        <input
                          type="text"
                          value={editData.jerseyNumber}
                          onChange={(e) => setEditData({ ...editData, jerseyNumber: e.target.value })}
                          placeholder="##"
                        />
                      </div>

                      <div className="form-group">
                        <label>Position</label>
                        <input
                          type="text"
                          value={editData.position}
                          onChange={(e) => setEditData({ ...editData, position: e.target.value })}
                          placeholder="e.g., Forward, Guard"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="form-actions">
                <button 
                  type="button" 
                  onClick={handleCancel}
                  className="cancel-button"
                  disabled={loading}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="save-button"
                  disabled={loading}
                >
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
// ============================================================================
// HOME COMPONENT
// ============================================================================

const Home: React.FC<{ teamId: string }> = ({ teamId }) => {
  const { currentUser } = useAuth();
  const [upcomingEvents, setUpcomingEvents] = useState<Event[]>([]);
  const [allAvailabilities, setAllAvailabilities] = useState<Availability[]>([]);
  const [teamUsers, setTeamUsers] = useState<{ [uid: string]: User }>({});
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [showEventDetail, setShowEventDetail] = useState(false);
  const [isEditingEvent, setIsEditingEvent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [currentTeam, setCurrentTeam] = useState<Team | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const [editEvent, setEditEvent] = useState({
    type: 'practice' as 'game' | 'practice' | 'other',
    homeAway: 'home' as 'home' | 'away',
    title: '',
    date: '',
    time: '',
    location: '',
    description: ''
  });

  useEffect(() => {
    fetchUpcomingEvents();
    fetchTeamUsers();
    fetchCurrentTeam();
  }, [currentUser, teamId]);

  const fetchCurrentTeam = async () => {
    if (!teamId) return;

    try {
      const teamDoc = await getDoc(doc(db, 'teams', teamId));
      if (teamDoc.exists()) {
        setCurrentTeam({
          id: teamDoc.id,
          ...teamDoc.data(),
          createdAt: teamDoc.data().createdAt?.toDate()
        } as Team);
      }
    } catch (error) {
      console.error('Error fetching team:', error);
    }
  };

  const fetchTeamUsers = async () => {
    if (!currentUser) return;

    try {
      const usersRef = collection(db, 'users');
      const q = query(
        usersRef,
        where('teamId', '==', teamId)
      );

      const snapshot = await getDocs(q);
      const usersMap: { [uid: string]: User } = {};
      snapshot.docs.forEach(doc => {
        usersMap[doc.id] = doc.data() as User;
      });

      setTeamUsers(usersMap);
    } catch (error) {
      console.error('Error fetching team users:', error);
    }
  };

  const fetchUpcomingEvents = async () => {
    if (!currentUser) return;

    try {
      const eventsRef = collection(db, 'events');
      const q = query(
        eventsRef,
        where('teamId', '==', teamId),
        where('date', '>=', Timestamp.now()),
        orderBy('date', 'asc'),
        limit(5)
      );

      const snapshot = await getDocs(q);
      const events = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        date: doc.data().date.toDate(),
        endDate: doc.data().endDate?.toDate()
      })) as Event[];

      setUpcomingEvents(events);

      // Fetch all availabilities for admin view
      if (currentUser.role === 'admin') {
        const availRef = collection(db, 'availabilities');
        const allAvailSnapshot = await getDocs(availRef);
        const allAvailList = allAvailSnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data(),
          updatedAt: doc.data().updatedAt.toDate()
        })) as Availability[];
        setAllAvailabilities(allAvailList);
      }
    } catch (error) {
      console.error('Error fetching events:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleEventClick = (event: Event) => {
    if (currentUser?.role === 'admin' || currentUser?.role === 'coach') {
      setSelectedEvent(event);
      setShowEventDetail(true);
      setIsEditingEvent(false);
      
      const eventDate = new Date(event.date);
      
      // Determine home/away from title
      let homeAway: 'home' | 'away' = 'home';
      if (event.type === 'game') {
        if (event.title.startsWith('@') || event.title.toLowerCase().includes('away')) {
          homeAway = 'away';
        }
      }
      
      setEditEvent({
        type: event.type,
        homeAway: homeAway,
        title: event.title,
        date: eventDate.toISOString().split('T')[0],
        time: eventDate.toTimeString().slice(0, 5),
        location: event.location,
        description: event.description || ''
      });
    }
  };

  const handleUpdateEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser || !selectedEvent) return;

    try {
      const dateTime = new Date(`${editEvent.date}T${editEvent.time}`);
      
      await updateDoc(doc(db, 'events', selectedEvent.id), {
        title: editEvent.title,
        type: editEvent.type,
        date: Timestamp.fromDate(dateTime),
        location: editEvent.location,
        description: editEvent.description
      });

      setIsEditingEvent(false);
      fetchUpcomingEvents();
      
      // Update selected event
      const updatedEvent = {
        ...selectedEvent,
        title: editEvent.title,
        type: editEvent.type,
        date: dateTime,
        location: editEvent.location,
        description: editEvent.description
      };
      setSelectedEvent(updatedEvent);
    } catch (error) {
      console.error('Error updating event:', error);
    }
  };

  const handleDeleteEvent = async () => {
    if (!currentUser || !selectedEvent) return;
    
    // Confirm before deleting
    if (!window.confirm(`Are you sure you want to delete "${selectedEvent.title}"? This action cannot be undone.`)) {
      return;
    }

    try {
      // Delete the event
      await deleteDoc(doc(db, 'events', selectedEvent.id));
      
      // Delete all associated availabilities
      const availRef = collection(db, 'availabilities');
      const availQuery = query(availRef, where('eventId', '==', selectedEvent.id));
      const availSnapshot = await getDocs(availQuery);
      
      // Delete all availability documents
      const deletePromises = availSnapshot.docs.map(doc => deleteDoc(doc.ref));
      await Promise.all(deletePromises);
      
      // Close modal and refresh events
      setShowEventDetail(false);
      setSelectedEvent(null);
      fetchUpcomingEvents(); 
    } catch (error) {
      console.error('Error deleting event:', error);
      alert('Failed to delete event. Please try again.');
    }
  };

  const getEventAvailabilities = (eventId: string) => {
    const eventAvails = allAvailabilities.filter(a => a.eventId === eventId);
    
    const available = eventAvails.filter(a => a.status === 'available');
    const maybe = eventAvails.filter(a => a.status === 'maybe');
    const unavailable = eventAvails.filter(a => a.status === 'unavailable');
    
    return { available, maybe, unavailable, total: eventAvails.length };
  };

  const formatDate = (date: Date) => {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    }).format(date);
  };

  const formatDateLong = (date: Date) => {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    }).format(date);
  };

  const getEventTypeColor = (type: string) => {
    switch (type) {
      case 'game': return 'event-game';
      case 'practice': return 'event-practice';
      default: return 'event-other';
    }
  };

  const isAdmin = currentUser?.role === 'admin';

  return (
    <div className="home-container">
      <div className="welcome-section">
        <h1>Welcome back, {currentUser?.displayName?.split(' ')[0]}!</h1>
        <p className="welcome-subtitle">Here's what's coming up</p>
      </div>

      <div className="upcoming-events">
        <div className="section-header">
          <h2>Upcoming Events</h2>
          <span className="event-count">{upcomingEvents.length} events</span>
        </div>

        {loading ? (
          <div className="loading-state">Loading events...</div>
        ) : upcomingEvents.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">📅</span>
            <p>No upcoming events scheduled</p>
          </div>
        ) : (
          <div className="events-list">
            {upcomingEvents.map(event => (
              <div 
                key={event.id} 
                className={`event-card ${getEventTypeColor(event.type)} ${isAdmin ? 'clickable' : ''}`}
                onClick={() => isAdmin && handleEventClick(event)}
              >
                <div className="event-type-badge">{event.type}</div>
                <h3 className="event-title">{event.title}</h3>
                <div className="event-details">
                  <div className="event-detail">
                    <span className="detail-icon">📅</span>
                    <span>{formatDate(event.date)}</span>
                  </div>
                  <div className="event-detail">
                    <span className="detail-icon">📍</span>
                    <span>{event.location}</span>
                  </div>
                </div>
                {event.description && (
                  <p className="event-description">{event.description}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="quick-stats">
        <div className="stat-card">
          <div className="stat-icon">🏆</div>
          <div className="stat-content">
            <span className="stat-label">Team Record</span>
            <span className="stat-value record-value">
              {currentTeam?.wins || 0}-{currentTeam?.losses || 0}
              {(currentTeam?.ties || 0) > 0 && `-${currentTeam?.ties}`}
            </span>
          </div>
        </div>

        {(currentUser?.role === 'admin' || currentUser?.role === 'coach') && currentTeam && (
          <div 
            className="stat-card"
            onClick={() => {
              navigator.clipboard.writeText(currentTeam.teamCode);
              setCodeCopied(true);
              setTimeout(() => setCodeCopied(false), 2000);
            }}
            style={{ cursor: 'pointer' }}
          >
            <div className="stat-icon">🔗</div>
            <div className="stat-content">
              <span className="stat-label">
                {codeCopied ? 'Copied!' : 'Team Code (Click to Copy)'}
              </span>
              <span className="stat-value">{currentTeam.teamCode}</span>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '8px', display: 'block' }}>
                Share this code with players, parents, and coaches to join your team
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Event Detail Modal */}
      {showEventDetail && selectedEvent && (
        <div className="modal-overlay" onClick={() => setShowEventDetail(false)}>
          <div className="modal-content event-detail-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{selectedEvent.title}</h2>
              <button className="modal-close" onClick={() => setShowEventDetail(false)}>✕</button>
            </div>

            <div className="modal-body">
              {!isEditingEvent ? (
                <>
                  <div className="event-detail-section">
                    <div className="section-header-with-action">
                      <h3>Event Details</h3>
                      <button 
                        className="edit-event-button-inline"
                        onClick={() => setIsEditingEvent(true)}
                      >
                        ✏️ Edit Event
                      </button>
                    </div>
                    <div className="detail-grid">
                      <div className="detail-item">
                        <span className="detail-label">Type</span>
                        <span className={`event-type-tag ${selectedEvent.type}`}>{selectedEvent.type}</span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">Date & Time</span>
                        <span className="detail-value">🕐 {formatDateLong(selectedEvent.date)}</span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">Location</span>
                        <span className="detail-value">📍 {selectedEvent.location}</span>
                      </div>
                      {selectedEvent.description && (
                        <div className="detail-item full-width">
                          <span className="detail-label">Description</span>
                          <span className="detail-value">{selectedEvent.description}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="event-detail-section">
                    <h3>Player Availability</h3>
                    {(() => {
                      const avails = getEventAvailabilities(selectedEvent.id);
                      return (
                        <>
                          <div className="availability-summary">
                            <div className="avail-stat available-stat">
                              <span className="avail-stat-number">{avails.available.length}</span>
                              <span className="avail-stat-label">Available</span>
                            </div>
                            <div className="avail-stat maybe-stat">
                              <span className="avail-stat-number">{avails.maybe.length}</span>
                              <span className="avail-stat-label">Maybe</span>
                            </div>
                            <div className="avail-stat unavailable-stat">
                              <span className="avail-stat-number">{avails.unavailable.length}</span>
                              <span className="avail-stat-label">Unavailable</span>
                            </div>
                            <div className="avail-stat total-stat">
                              <span className="avail-stat-number">{avails.total}</span>
                              <span className="avail-stat-label">Total Responses</span>
                            </div>
                          </div>

                          <div className="availability-lists">
                            {avails.available.length > 0 && (
                              <div className="avail-list">
                                <h4 className="avail-list-title available-title">✓ Available</h4>
                                <ul>
                                  {avails.available.map(a => (
                                    <li key={a.id} className="avail-list-item">
                                      {teamUsers[a.userId]?.displayName || 'Unknown User'}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {avails.maybe.length > 0 && (
                              <div className="avail-list">
                                <h4 className="avail-list-title maybe-title">? Maybe</h4>
                                <ul>
                                  {avails.maybe.map(a => (
                                    <li key={a.id} className="avail-list-item">
                                      {teamUsers[a.userId]?.displayName || 'Unknown User'}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {avails.unavailable.length > 0 && (
                              <div className="avail-list">
                                <h4 className="avail-list-title unavailable-title">✕ Unavailable</h4>
                                <ul>
                                  {avails.unavailable.map(a => (
                                    <li key={a.id} className="avail-list-item">
                                      {teamUsers[a.userId]?.displayName || 'Unknown User'}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {avails.total === 0 && (
                              <div className="empty-state">
                                <p>No availability responses yet</p>
                              </div>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>

                  <div className="modal-actions">
                    <button 
                      className="delete-event-button"
                      onClick={handleDeleteEvent}
                    >
                      🗑️ Delete Event
                    </button>
                  </div>
                </>
              ) : (
                <form onSubmit={handleUpdateEvent} className="edit-event-form">
                  <div className="form-row">
                    <div className="form-group">
                      <label>Type</label>
                      <select
                        value={editEvent.type}
                        onChange={(e) => {
                          const type = e.target.value as 'game' | 'practice' | 'other';
                          const titleMap = {
                            practice: 'Practice',
                            game: editEvent.homeAway === 'home' ? 'vs. TBD' : '@ TBD',
                            other: 'Event'
                          };
                          setEditEvent({ ...editEvent, type: type, title: titleMap[type] });
                        }}
                      >
                        <option value="practice">Practice</option>
                        <option value="game">Game</option>
                        <option value="other">Other</option>
                      </select>
                    </div>

                    {editEvent.type === 'game' && (
                      <div className="form-group">
                        <label>Home/Away</label>
                        <select
                          value={editEvent.homeAway}
                          onChange={(e) => {
                            const homeAway = e.target.value as 'home' | 'away';
                            const title = homeAway === 'home' ? 'vs. TBD' : '@ TBD';
                            setEditEvent({ 
                              ...editEvent, 
                              homeAway: homeAway,
                              title: editEvent.type === 'game' ? title : editEvent.title
                            });
                          }}
                        >
                          <option value="home">Home</option>
                          <option value="away">Away</option>
                        </select>
                      </div>
                    )}

                    <div className="form-group">
                      <label>Event Title</label>
                      <input
                        type="text"
                        value={editEvent.title}
                        onChange={(e) => setEditEvent({ ...editEvent, title: e.target.value })}
                        required
                        placeholder={
                          editEvent.type === 'game' 
                            ? (editEvent.homeAway === 'home' ? 'vs. Team Name' : '@ Team Name')
                            : 'Event title'
                        }
                      />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label>Date</label>
                      <input
                        type="date"
                        value={editEvent.date}
                        onChange={(e) => setEditEvent({ ...editEvent, date: e.target.value })}
                        required
                      />
                    </div>

                    <div className="form-group">
                      <label>Time</label>
                      <input
                        type="time"
                        value={editEvent.time}
                        onChange={(e) => setEditEvent({ ...editEvent, time: e.target.value })}
                        required
                      />
                    </div>
                  </div>

                  <div className="form-group">
                    <label>Location</label>
                    <input
                      type="text"
                      value={editEvent.location}
                      onChange={(e) => setEditEvent({ ...editEvent, location: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label>Description (Optional)</label>
                    <textarea
                      value={editEvent.description}
                      onChange={(e) => setEditEvent({ ...editEvent, description: e.target.value })}
                      rows={3}
                    />
                  </div>

                  <div className="form-actions">
                    <button 
                      type="button" 
                      onClick={() => setIsEditingEvent(false)}
                      className="cancel-button"
                    >
                      Cancel
                    </button>
                    <button type="submit" className="submit-button">
                      Save Changes
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// SCHEDULE COMPONENT
// ============================================================================

const Schedule: React.FC<{ teamId: string }> = ({ teamId }) => {
  const { currentUser } = useAuth();
  const [events, setEvents] = useState<Event[]>([]);
  const [filteredEvents, setFilteredEvents] = useState<Event[]>([]);
  const [availabilities, setAvailabilities] = useState<{ [eventId: string]: Availability }>({});
  const [allAvailabilities, setAllAvailabilities] = useState<Availability[]>([]);
  const [teamUsers, setTeamUsers] = useState<{ [uid: string]: User }>({});
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [showEventDetail, setShowEventDetail] = useState(false);
  const [isEditingEvent, setIsEditingEvent] = useState(false);
  const [loading, setLoading] = useState(true);

  const [showReportScore, setShowReportScore] = useState(false);
  const [scoreData, setScoreData] = useState({
    result: 'win' as 'win' | 'loss' | 'tie',
    teamScore: '',
    opponentScore: ''
  });
  
  // Filter and pagination state
  const [filter, setFilter] = useState<'all' | 'practice' | 'game'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const eventsPerPage = 10;

  const [newEvent, setNewEvent] = useState({
    type: 'practice' as 'game' | 'practice' | 'other',
    homeAway: 'home' as 'home' | 'away',
    title: 'Practice',
    date: new Date(),
    time: '',
    location: '',
    description: '',
    isRepeating: false,
    repeatFrequency: 'weekly' as 'daily' | 'weekly' | 'biweekly' | 'monthly',
    repeatEndDate: null as Date | null
  });

  const [editEvent, setEditEvent] = useState({
    type: 'practice' as 'game' | 'practice' | 'other',
    homeAway: 'home' as 'home' | 'away',
    title: '',
    date: '',
    time: '',
    location: '',
    description: ''
  });

  useEffect(() => {
    fetchEvents();
    fetchTeamUsers();
  }, [currentUser, teamId]);

  useEffect(() => {
    applyFilters();
  }, [events, filter]);

  const fetchTeamUsers = async () => {
    if (!currentUser) return;

    try {
      const teamMembersRef = collection(db, 'team_members');
      const q = query(
        teamMembersRef,
        where('teamId', '==', teamId)
      );

      const membersSnapshot = await getDocs(q);
      const userIds = membersSnapshot.docs.map(doc => doc.data().userId);

      const userPromises = userIds.map(userId => 
        getDoc(doc(db, 'users', userId))
      );
      const userDocs = await Promise.all(userPromises);

      const usersMap: { [uid: string]: User } = {};
      userDocs.forEach(doc => {
        if (doc.exists()) {
          usersMap[doc.id] = doc.data() as User;
        }
      });

      setTeamUsers(usersMap);
    } catch (error) {
      console.error('Error fetching team users:', error);
    }
  };

  const fetchEvents = async () => {
    if (!currentUser) return;

    try {
      const eventsRef = collection(db, 'events');
      const q = query(
        eventsRef,
        where('teamId', '==', teamId),
        orderBy('date', 'asc')
      );

      const snapshot = await getDocs(q);
      const eventsList = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        date: doc.data().date.toDate(),
        endDate: doc.data().endDate?.toDate()
      })) as Event[];

      // Sort: recent games (within 24hrs) first, then upcoming, then past
      const now = new Date();
      const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      
      const recentGames = eventsList.filter(e => 
        e.type === 'game' && 
        e.date < now && 
        e.date >= twentyFourHoursAgo
      );
      
      const upcomingEvents = eventsList.filter(e => e.date >= now);
      
      const pastEvents = eventsList.filter(e => 
        e.date < twentyFourHoursAgo
      );
      
      const sortedEvents = [...recentGames, ...upcomingEvents, ...pastEvents];
      setEvents(sortedEvents);

      // Fetch user's own availabilities
      const availRef = collection(db, 'availabilities');
      const availQuery = query(
        availRef,
        where('userId', '==', currentUser.uid)
      );

      const availSnapshot = await getDocs(availQuery);
      const availMap: { [eventId: string]: Availability } = {};
      availSnapshot.docs.forEach(doc => {
        const data = doc.data();
        availMap[data.eventId] = {
          id: doc.id,
          ...data,
          updatedAt: data.updatedAt.toDate()
        } as Availability;
      });

      setAvailabilities(availMap);

      // Fetch all availabilities for admin view
      if (currentUser.role === 'admin' || currentUser.role === 'coach') {
        const allAvailQuery = query(availRef);
        const allAvailSnapshot = await getDocs(allAvailQuery);
        const allAvailList = allAvailSnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data(),
          updatedAt: doc.data().updatedAt.toDate()
        })) as Availability[];
        setAllAvailabilities(allAvailList);
      }
    } catch (error) {
      console.error('Error fetching events:', error);
    } finally {
      setLoading(false);
    }
  };

  const applyFilters = () => {
    let filtered = [...events];

    // Apply type filter
    if (filter === 'practice') {
      filtered = filtered.filter(e => e.type === 'practice');
    } else if (filter === 'game') {
      filtered = filtered.filter(e => e.type === 'game');
    }

    setFilteredEvents(filtered);
    setCurrentPage(1); // Reset to first page when filter changes
  };

  const handleTypeChange = (type: 'game' | 'practice' | 'other') => {
    const titleMap = {
      practice: 'Practice',
      game: newEvent.homeAway === 'home' ? 'vs. TBD' : '@ TBD',
      other: 'Event'
    };
    
    setNewEvent({
      ...newEvent,
      type: type,
      title: titleMap[type]
    });
  };

  const handleHomeAwayChange = (homeAway: 'home' | 'away') => {
    const title = homeAway === 'home' ? 'vs. TBD' : '@ TBD';
    
    setNewEvent({
      ...newEvent,
      homeAway: homeAway,
      title: newEvent.type === 'game' ? title : newEvent.title
    });
  };

  const generateRepeatingEvents = (startDate: Date): Date[] => {
    const events: Date[] = [];
    let currentDate = new Date(startDate);
    
    const endDate = newEvent.repeatEndDate;
    
    if (!endDate) {
      return [startDate];
    }
    
    while (currentDate <= endDate) {
      events.push(new Date(currentDate));
      
      switch (newEvent.repeatFrequency) {
        case 'daily':
          currentDate.setDate(currentDate.getDate() + 1);
          break;
        case 'weekly':
          currentDate.setDate(currentDate.getDate() + 7);
          break;
        case 'biweekly':
          currentDate.setDate(currentDate.getDate() + 14);
          break;
        case 'monthly':
          currentDate.setMonth(currentDate.getMonth() + 1);
          break;
      }
    }
    
    return events;
  };

  const handleReportScore = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser || !selectedEvent) return;

    try {
      const updates: any = {
        gameResult: scoreData.result,
        teamScore: parseInt(scoreData.teamScore),
        opponentScore: parseInt(scoreData.opponentScore),
        resultReportedBy: currentUser.uid,
        resultReportedAt: Timestamp.now()
      };

      await updateDoc(doc(db, 'events', selectedEvent.id), updates);

      // Update team record
      await updateTeamRecord(
        teamId, 
        scoreData.result
      );

      setShowReportScore(false);
      setScoreData({ result: 'win', teamScore: '', opponentScore: '' });
      fetchEvents();
      
      const updatedEvent = {
        ...selectedEvent,
        ...updates,
        resultReportedAt: new Date()
      };
      setSelectedEvent(updatedEvent);
    } catch (error) {
      console.error('Error reporting score:', error);
      alert('Failed to report score. Please try again.');
    }
  };

  const updateTeamRecord = async (teamId: string, result: 'win' | 'loss' | 'tie') => {
    try {
      const teamRef = doc(db, 'teams', teamId);
      const teamDoc = await getDoc(teamRef);
      
      if (teamDoc.exists()) {
        const currentData = teamDoc.data();
        const updates: any = {
          wins: currentData.wins || 0,
          losses: currentData.losses || 0,
          ties: currentData.ties || 0
        };

        if (result === 'win') {
          updates.wins += 1;
        } else if (result === 'loss') {
          updates.losses += 1;
        } else if (result === 'tie') {
          updates.ties += 1;
        }

        await updateDoc(teamRef, updates);
      }
    } catch (error) {
      console.error('Error updating team record:', error);
    }
  };

  const handleAddEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    try {
      const eventDate = new Date(newEvent.date);
      const [hours, minutes] = newEvent.time.split(':');
      eventDate.setHours(parseInt(hours), parseInt(minutes));
      
      if (newEvent.isRepeating && newEvent.repeatEndDate) {
        const events = generateRepeatingEvents(eventDate);
        
        const addPromises = events.map(date => 
          addDoc(collection(db, 'events'), {
            title: newEvent.title,
            type: newEvent.type,
            date: Timestamp.fromDate(date),
            location: newEvent.location,
            description: newEvent.description,
            teamId: teamId,
            createdBy: currentUser.uid,
            createdAt: Timestamp.now(),
            reminderSent: false,
            reminderSentAt: null
          })
        );
        
        await Promise.all(addPromises);
      } else {
        await addDoc(collection(db, 'events'), {
          title: newEvent.title,
          type: newEvent.type,
          date: Timestamp.fromDate(eventDate),
          location: newEvent.location,
          description: newEvent.description,
          teamId: teamId,
          createdBy: currentUser.uid,
          createdAt: Timestamp.now(),
          reminderSent: false,
          reminderSentAt: null
        });
      }

      setNewEvent({
        type: 'practice',
        homeAway: 'home',
        title: 'Practice',
        date: new Date(),
        time: '',
        location: '',
        description: '',
        isRepeating: false,
        repeatFrequency: 'weekly',
        repeatEndDate: null
      });
      setShowAddEvent(false);
      fetchEvents();
    } catch (error) {
      console.error('Error adding event:', error);
    }
  };

  const handleUpdateEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser || !selectedEvent) return;

    try {
      const dateTime = new Date(`${editEvent.date}T${editEvent.time}`);
      
      await updateDoc(doc(db, 'events', selectedEvent.id), {
        title: editEvent.title,
        type: editEvent.type,
        date: Timestamp.fromDate(dateTime),
        location: editEvent.location,
        description: editEvent.description
      });

      setIsEditingEvent(false);
      fetchEvents();
      
      const updatedEvent = {
        ...selectedEvent,
        title: editEvent.title,
        type: editEvent.type,
        date: dateTime,
        location: editEvent.location,
        description: editEvent.description
      };
      setSelectedEvent(updatedEvent);
    } catch (error) {
      console.error('Error updating event:', error);
    }
  };

  const handleAvailability = async (eventId: string, status: 'available' | 'unavailable' | 'maybe') => {
    if (!currentUser) return;

    try {
      const existing = availabilities[eventId];

      // Update or create availability for current user
      if (existing) {
        await updateDoc(doc(db, 'availabilities', existing.id), {
          status,
          updatedAt: Timestamp.now()
        });
      } else {
        await addDoc(collection(db, 'availabilities'), {
          eventId,
          userId: currentUser.uid,
          status,
          updatedAt: Timestamp.now()
        });
      }

      // If user is a parent, sync to linked players
      if (currentUser.role === 'parent' && currentUser.linkedPlayerIds) {
        for (const playerId of currentUser.linkedPlayerIds) {
          // Find or create availability for player
          const playerAvailRef = collection(db, 'availabilities');
          const playerAvailQuery = query(
            playerAvailRef,
            where('eventId', '==', eventId),
            where('userId', '==', playerId)
          );
          const playerAvailSnapshot = await getDocs(playerAvailQuery);

          if (!playerAvailSnapshot.empty) {
            const playerAvailDoc = playerAvailSnapshot.docs[0];
            await updateDoc(playerAvailDoc.ref, {
              status,
              updatedAt: Timestamp.now(),
              setByParent: true
            });
          } else {
            await addDoc(collection(db, 'availabilities'), {
              eventId,
              userId: playerId,
              playerId: playerId, // Add this to track it's for a player
              status,
              updatedAt: Timestamp.now(),
              setByParent: true
            });
          }
        }
      }

      fetchEvents();
    } catch (error) {
      console.error('Error updating availability:', error);
    }
  };

  const handleEventClick = (event: Event) => {
    if (currentUser?.role === 'admin' || currentUser?.role === 'coach') {
      setSelectedEvent(event);
      setShowEventDetail(true);
      setIsEditingEvent(false);
      
      const eventDate = new Date(event.date);
      
      // Determine home/away from title
      let homeAway: 'home' | 'away' = 'home';
      if (event.type === 'game') {
        if (event.title.startsWith('@') || event.title.toLowerCase().includes('away') || event.title.toLowerCase().includes('at ')) {
          homeAway = 'away';
        }
      }
      
      setEditEvent({
        type: event.type,
        homeAway: homeAway,
        title: event.title,
        date: eventDate.toISOString().split('T')[0],
        time: eventDate.toTimeString().slice(0, 5),
        location: event.location,
        description: event.description || ''
      });
    }
  };

  const getEventAvailabilities = (eventId: string) => {
    const eventAvails = allAvailabilities.filter(a => a.eventId === eventId);
    
    const available = eventAvails.filter(a => a.status === 'available');
    const maybe = eventAvails.filter(a => a.status === 'maybe');
    const unavailable = eventAvails.filter(a => a.status === 'unavailable');
    
    return { available, maybe, unavailable, total: eventAvails.length };
  };

  const formatDate = (date: Date) => {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    }).format(date);
  };

  const isUpcoming = (date: Date) => date > new Date();

  // Pagination logic
  const indexOfLastEvent = currentPage * eventsPerPage;
  const indexOfFirstEvent = indexOfLastEvent - eventsPerPage;
  const currentEvents = filteredEvents.slice(indexOfFirstEvent, indexOfLastEvent);
  const totalPages = Math.ceil(filteredEvents.length / eventsPerPage);

  const paginate = (pageNumber: number) => {
    setCurrentPage(pageNumber);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="schedule-container">
      <div className="schedule-header">
        <div className="schedule-header-left">
          <h1>Schedule</h1>
          <div className="filter-dropdown">
            <select 
              value={filter} 
              onChange={(e) => setFilter(e.target.value as 'all' | 'practice' | 'game')}
              className="filter-select"
            >
              <option value="all">All Events</option>
              <option value="practice">Practices</option>
              <option value="game">Games</option>
            </select>
          </div>
        </div>
        {(currentUser?.role === 'admin' || currentUser?.role === 'coach') && (
          <button 
            className="add-event-button"
            onClick={() => setShowAddEvent(!showAddEvent)}
          >
            {showAddEvent ? '✕ Cancel' : '+ Add Event'}
          </button>
        )}
      </div>

      {showAddEvent && (currentUser?.role === 'admin' || currentUser?.role === 'coach') && (
        <form onSubmit={handleAddEvent} className="add-event-form">
          <div className="form-row">
            <div className="form-group">
              <label>Type</label>
              <select
                value={newEvent.type}
                onChange={(e) => handleTypeChange(e.target.value as any)}
              >
                <option value="practice">Practice</option>
                <option value="game">Game</option>
                <option value="other">Other</option>
              </select>
            </div>

            {newEvent.type === 'game' && (
              <div className="form-group">
                <label>Home/Away</label>
                <select
                  value={newEvent.homeAway}
                  onChange={(e) => handleHomeAwayChange(e.target.value as 'home' | 'away')}
                >
                  <option value="home">Home</option>
                  <option value="away">Away</option>
                </select>
              </div>
            )}

            <div className="form-group">
              <label>Event Title</label>
              <input
                type="text"
                value={newEvent.title}
                onChange={(e) => setNewEvent({ ...newEvent, title: e.target.value })}
                required
                placeholder={
                  newEvent.type === 'game' 
                    ? (newEvent.homeAway === 'home' ? 'vs. Team Name' : '@ Team Name')
                    : 'Event title'
                }
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>Date</label>
              <DatePicker
                selected={newEvent.date}
                onChange={(date: any) => setNewEvent({ ...newEvent, date: date || new Date() })}
                dateFormat="MMMM d, yyyy"
                minDate={new Date()}
                required
                className="date-picker-input"
              />
            </div>

            <div className="form-group">
              <label>Time</label>
              <input
                type="time"
                value={newEvent.time}
                onChange={(e) => setNewEvent({ ...newEvent, time: e.target.value })}
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label>Location</label>
            <input
              type="text"
              value={newEvent.location}
              onChange={(e) => setNewEvent({ ...newEvent, location: e.target.value })}
              required
              placeholder="Field address or name"
            />
          </div>

          <div className="form-group">
            <label>Description (Optional)</label>
            <textarea
              value={newEvent.description}
              onChange={(e) => setNewEvent({ ...newEvent, description: e.target.value })}
              placeholder="Additional details..."
              rows={3}
            />
          </div>

          <div className="form-group">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={newEvent.isRepeating}
                onChange={(e) => setNewEvent({ ...newEvent, isRepeating: e.target.checked })}
              />
              <span>Repeat this event</span>
            </label>
          </div>

          {newEvent.isRepeating && (
            <div className="repeat-options">
              <div className="form-row">
                <div className="form-group">
                  <label>Repeat Frequency</label>
                  <select
                    value={newEvent.repeatFrequency}
                    onChange={(e) => setNewEvent({ ...newEvent, repeatFrequency: e.target.value as any })}
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="biweekly">Every 2 Weeks</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Repeat Until</label>
                  <DatePicker
                    selected={newEvent.repeatEndDate}
                    onChange={(date: any) => setNewEvent({ ...newEvent, repeatEndDate: date })}
                    dateFormat="MMMM d, yyyy"
                    minDate={newEvent.date}
                    placeholderText="Select end date"
                    className="date-picker-input"
                    isClearable
                  />
                </div>
              </div>
            </div>
          )}

          <button type="submit" className="submit-button">
            {newEvent.isRepeating && newEvent.repeatEndDate 
              ? `Create Repeating Events` 
              : 'Create Event'}
          </button>
        </form>
      )}

      {loading ? (
        <div className="loading-state">Loading schedule...</div>
      ) : filteredEvents.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">📅</span>
          <p>No {filter === 'all' ? '' : filter === 'practice' ? 'practice' : 'game'} events scheduled yet</p>
        </div>
      ) : (
        <>
          <div className="events-calendar">
            {currentEvents.map(event => {
              const availability = availabilities[event.id];
              const upcoming = isUpcoming(event.date);
              const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'coach';

              return (
                <div 
                  key={event.id} 
                  className={`calendar-event ${event.type} ${!upcoming ? 'past' : ''} ${isAdmin ? 'clickable' : ''}`}
                  onClick={() => isAdmin && handleEventClick(event)}
                >
                  <div className="event-left">
                    <div className="event-date-badge">
                      <span className="date-day">{event.date.getDate()}</span>
                      <span className="date-month">
                        {event.date.toLocaleDateString('en-US', { month: 'short' })}
                      </span>
                    </div>
                  </div>

                  <div className="event-center">
                    <div className="event-type-tag">{event.type}</div>
                    <h3>{event.title}</h3>
                    <div className="event-info">
                      <span>🕐 {formatDate(event.date)}</span>
                      <span>📍 {event.location}</span>
                    </div>
                    {event.description && (
                      <p className="event-desc">{event.description}</p>
                    )}
                  </div>

                  {upcoming && !isAdmin && (
                    <div className="event-right">
                      <span className="availability-label">Your Availability</span>
                      <div className="availability-buttons">
                        <button
                          className={`avail-btn available ${availability?.status === 'available' ? 'active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAvailability(event.id, 'available');
                          }}
                        >
                          ✓ Available
                        </button>
                        <button
                          className={`avail-btn maybe ${availability?.status === 'maybe' ? 'active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAvailability(event.id, 'maybe');
                          }}
                        >
                          ? Maybe
                        </button>
                        <button
                          className={`avail-btn unavailable ${availability?.status === 'unavailable' ? 'active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAvailability(event.id, 'unavailable');
                          }}
                        >
                          ✕ Unavailable
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="pagination">
              <button
                onClick={() => paginate(currentPage - 1)}
                disabled={currentPage === 1}
                className="pagination-button"
              >
                ← Previous
              </button>
              
              <div className="pagination-numbers">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map(number => (
                  <button
                    key={number}
                    onClick={() => paginate(number)}
                    className={`pagination-number ${currentPage === number ? 'active' : ''}`}
                  >
                    {number}
                  </button>
                ))}
              </div>

              <button
                onClick={() => paginate(currentPage + 1)}
                disabled={currentPage === totalPages}
                className="pagination-button"
              >
                Next →
              </button>
            </div>
          )}
        </>
      )}

      {/* Event Detail Modal */}
      {showEventDetail && selectedEvent && (
        <div className="modal-overlay" onClick={() => setShowEventDetail(false)}>
          <div className="modal-content event-detail-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{selectedEvent.title}</h2>
              <div className="modal-header-actions">
                {!isEditingEvent && !showReportScore && (
                  <button 
                    className="edit-event-button-header"
                    onClick={() => setIsEditingEvent(true)}
                  >
                    ✏️ Edit Event
                  </button>
                )}
                <button className="modal-close" onClick={() => setShowEventDetail(false)}>✕</button>
              </div>
            </div>

            <div className="modal-body">
              {!isEditingEvent && !showReportScore ? (
                <>
                  <div className="event-detail-section">
                    <h3>Event Details</h3>
                    <div className="detail-grid">
                      <div className="detail-item">
                        <span className="detail-label">Type</span>
                        <span className={`event-type-tag ${selectedEvent.type}`}>{selectedEvent.type}</span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">Date & Time</span>
                        <span className="detail-value">🕐 {formatDate(selectedEvent.date)}</span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">Location</span>
                        <span className="detail-value">📍 {selectedEvent.location}</span>
                      </div>
                      {selectedEvent.description && (
                        <div className="detail-item full-width">
                          <span className="detail-label">Description</span>
                          <span className="detail-value">{selectedEvent.description}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Game Result Display */}
                  {selectedEvent.type === 'game' && selectedEvent.gameResult && (
                    <div className="event-detail-section">
                      <h3>Game Result</h3>
                      <div className="game-result-display">
                        <div className={`result-badge result-${selectedEvent.gameResult}`}>
                          {selectedEvent.gameResult === 'win' ? '🏆 WIN' : 
                          selectedEvent.gameResult === 'loss' ? '❌ LOSS' : 
                          '🤝 TIE'}
                        </div>
                        <div className="score-display">
                          <span className="score-large">{selectedEvent.teamScore}</span>
                          <span className="score-separator">-</span>
                          <span className="score-large">{selectedEvent.opponentScore}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Availability section */}
                  <div className="event-detail-section">
                    <h3>Player Availability</h3>
                    {(() => {
                      const avails = getEventAvailabilities(selectedEvent.id);
                      return (
                        <>
                          <div className="availability-summary">
                            <div className="avail-stat available-stat">
                              <span className="avail-stat-number">{avails.available.length}</span>
                              <span className="avail-stat-label">Available</span>
                            </div>
                            <div className="avail-stat maybe-stat">
                              <span className="avail-stat-number">{avails.maybe.length}</span>
                              <span className="avail-stat-label">Maybe</span>
                            </div>
                            <div className="avail-stat unavailable-stat">
                              <span className="avail-stat-number">{avails.unavailable.length}</span>
                              <span className="avail-stat-label">Unavailable</span>
                            </div>
                            <div className="avail-stat total-stat">
                              <span className="avail-stat-number">{avails.total}</span>
                              <span className="avail-stat-label">Total Responses</span>
                            </div>
                          </div>

                          <div className="availability-lists">
                            {avails.available.length > 0 && (
                              <div className="avail-list">
                                <h4 className="avail-list-title available-title">✓ Available</h4>
                                <ul>
                                  {avails.available.map(a => (
                                    <li key={a.id} className="avail-list-item">
                                      {teamUsers[a.userId]?.displayName || 'Unknown User'}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {avails.maybe.length > 0 && (
                              <div className="avail-list">
                                <h4 className="avail-list-title maybe-title">? Maybe</h4>
                                <ul>
                                  {avails.maybe.map(a => (
                                    <li key={a.id} className="avail-list-item">
                                      {teamUsers[a.userId]?.displayName || 'Unknown User'}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {avails.unavailable.length > 0 && (
                              <div className="avail-list">
                                <h4 className="avail-list-title unavailable-title">✕ Unavailable</h4>
                                <ul>
                                  {avails.unavailable.map(a => (
                                    <li key={a.id} className="avail-list-item">
                                      {teamUsers[a.userId]?.displayName || 'Unknown User'}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {avails.total === 0 && (
                              <div className="empty-state">
                                <p>No availability responses yet</p>
                              </div>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>

                  {/* Show Report Score button for games that have passed */}
                  {selectedEvent.type === 'game' && 
                  selectedEvent.date < new Date() && 
                  !selectedEvent.gameResult && (
                    <div className="modal-actions">
                      <button 
                        className="report-score-button"
                        onClick={() => setShowReportScore(true)}
                      >
                        📊 Report Score
                      </button>
                    </div>
                  )}
                </>
              ) : showReportScore ? (
                <form onSubmit={handleReportScore} className="report-score-form">
                  <h3>Report Game Result</h3>
                  
                  <div className="form-group">
                    <label>Result</label>
                    <div className="result-buttons">
                      <button
                        type="button"
                        className={`result-option ${scoreData.result === 'win' ? 'active win' : ''}`}
                        onClick={() => setScoreData({ ...scoreData, result: 'win' })}
                      >
                        🏆 Win
                      </button>
                      <button
                        type="button"
                        className={`result-option ${scoreData.result === 'loss' ? 'active loss' : ''}`}
                        onClick={() => setScoreData({ ...scoreData, result: 'loss' })}
                      >
                        ❌ Loss
                      </button>
                      <button
                        type="button"
                        className={`result-option ${scoreData.result === 'tie' ? 'active tie' : ''}`}
                        onClick={() => setScoreData({ ...scoreData, result: 'tie' })}
                      >
                        🤝 Tie
                      </button>
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label>Your Team's Score</label>
                      <input
                        type="number"
                        min="0"
                        value={scoreData.teamScore}
                        onChange={(e) => setScoreData({ ...scoreData, teamScore: e.target.value })}
                        required
                        placeholder="0"
                      />
                    </div>

                    <div className="form-group">
                      <label>Opponent's Score</label>
                      <input
                        type="number"
                        min="0"
                        value={scoreData.opponentScore}
                        onChange={(e) => setScoreData({ ...scoreData, opponentScore: e.target.value })}
                        required
                        placeholder="0"
                      />
                    </div>
                  </div>

                  <div className="form-actions">
                    <button 
                      type="button" 
                      onClick={() => setShowReportScore(false)}
                      className="cancel-button"
                    >
                      Cancel
                    </button>
                    <button type="submit" className="submit-button">
                      Submit Result
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleUpdateEvent} className="edit-event-form">
                  <div className="form-row">
                    <div className="form-group">
                      <label>Type</label>
                      <select
                        value={editEvent.type}
                        onChange={(e) => {
                          const type = e.target.value as 'game' | 'practice' | 'other';
                          const titleMap = {
                            practice: 'Practice',
                            game: editEvent.homeAway === 'home' ? 'vs. TBD' : '@ TBD',
                            other: 'Event'
                          };
                          setEditEvent({ ...editEvent, type: type, title: titleMap[type] });
                        }}
                      >
                        <option value="practice">Practice</option>
                        <option value="game">Game</option>
                        <option value="other">Other</option>
                      </select>
                    </div>

                    {editEvent.type === 'game' && (
                      <div className="form-group">
                        <label>Home/Away</label>
                        <select
                          value={editEvent.homeAway}
                          onChange={(e) => {
                            const homeAway = e.target.value as 'home' | 'away';
                            const title = homeAway === 'home' ? 'vs. TBD' : '@ TBD';
                            setEditEvent({ 
                              ...editEvent, 
                              homeAway: homeAway,
                              title: editEvent.type === 'game' ? title : editEvent.title
                            });
                          }}
                        >
                          <option value="home">Home</option>
                          <option value="away">Away</option>
                        </select>
                      </div>
                    )}

                    <div className="form-group">
                      <label>Event Title</label>
                      <input
                        type="text"
                        value={editEvent.title}
                        onChange={(e) => setEditEvent({ ...editEvent, title: e.target.value })}
                        required
                        placeholder={
                          editEvent.type === 'game' 
                            ? (editEvent.homeAway === 'home' ? 'vs. Team Name' : '@ Team Name')
                            : 'Event title'
                        }
                      />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label>Date</label>
                      <input
                        type="date"
                        value={editEvent.date}
                        onChange={(e) => setEditEvent({ ...editEvent, date: e.target.value })}
                        required
                      />
                    </div>

                    <div className="form-group">
                      <label>Time</label>
                      <input
                        type="time"
                        value={editEvent.time}
                        onChange={(e) => setEditEvent({ ...editEvent, time: e.target.value })}
                        required
                      />
                    </div>
                  </div>

                  <div className="form-group">
                    <label>Location</label>
                    <input
                      type="text"
                      value={editEvent.location}
                      onChange={(e) => setEditEvent({ ...editEvent, location: e.target.value })}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label>Description (Optional)</label>
                    <textarea
                      value={editEvent.description}
                      onChange={(e) => setEditEvent({ ...editEvent, description: e.target.value })}
                      rows={3}
                    />
                  </div>

                  <div className="form-actions">
                    <button 
                      type="button" 
                      onClick={() => setIsEditingEvent(false)}
                      className="cancel-button"
                    >
                      Cancel
                    </button>
                    <button type="submit" className="submit-button">
                      Save Changes
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// ROSTER COMPONENT
// ============================================================================

const Roster: React.FC<{ teamId: string }> = ({ teamId }) => {
  const { currentUser } = useAuth();
  const [teamMembers, setTeamMembers] = useState<(User & { teamRole: UserRole; memberId: string })[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editData, setEditData] = useState({
    jerseyNumber: '',
    position: ''
  });

  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteData, setInviteData] = useState({
    playerEmail: '',
    parentEmails: [''],
    jerseyNumber: '',
    position: ''
  });
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState('');

  useEffect(() => {
    fetchRoster();
  }, [currentUser, teamId]);

  const fetchRoster = async () => {
    if (!teamId) return;

    try {
      const teamMembersRef = collection(db, 'team_members');
      const membersQuery = query(
        teamMembersRef,
        where('teamId', '==', teamId)
      );

      const membersSnapshot = await getDocs(membersQuery);
      
      if (membersSnapshot.empty) {
        console.log('No team members found for this team');
        setTeamMembers([]);
        setLoading(false);
        return;
      }

      const memberData = membersSnapshot.docs.map(doc => {
        const data = doc.data();
        return {
          memberId: doc.id,
          userId: data.userId,
          teamRole: data.role as UserRole,
          // Only include jersey/position if they exist in this team's data
          jerseyNumber: data.jerseyNumber || undefined,
          position: data.position || undefined
        };
      });

      const userPromises = memberData.map(member => 
        getDoc(doc(db, 'users', member.userId))
      );
      
      const userDocs = await Promise.all(userPromises);
      
      const members = userDocs
        .map((userDoc, index) => {
          if (userDoc.exists()) {
            const userData = userDoc.data() as User;
            return {
              ...userData,
              memberId: memberData[index].memberId,
              teamRole: memberData[index].teamRole,
              // Use team-specific data only
              jerseyNumber: memberData[index].jerseyNumber,
              position: memberData[index].position
            };
          }
          return null;
        })
        .filter(member => member !== null) as (User & { teamRole: UserRole; memberId: string })[];

      setTeamMembers(members);
    } catch (error) {
      console.error('Error fetching roster:', error);
      setTeamMembers([]);
    } finally {
      setLoading(false);
    }
  };

  const handleEditClick = (member: User & { teamRole: UserRole; memberId: string }) => {
    setEditingMemberId(member.memberId);
    setEditData({
      jerseyNumber: member.jerseyNumber || '',
      position: member.position || ''
    });
  };

  const handleSaveEdit = async (memberId: string) => {
    try {
      await updateDoc(doc(db, 'team_members', memberId), {
        jerseyNumber: editData.jerseyNumber,
        position: editData.position
      });

      setEditingMemberId(null);
      fetchRoster();
    } catch (error) {
      console.error('Error updating player info:', error);
      alert('Failed to update player information.');
    }
  };

  const handleCancelEdit = () => {
    setEditingMemberId(null);
    setEditData({ jerseyNumber: '', position: '' });
  };

  const groupUsersByRole = () => {
    const coaches = teamMembers.filter(u => u.teamRole === 'admin' || u.teamRole === 'coach');
    const parents = teamMembers.filter(u => u.teamRole === 'parent');
    const players = teamMembers.filter(u => u.teamRole === 'player');

    return { coaches, parents, players };
  };

  // Add parent email field
  const addParentEmailField = () => {
    setInviteData(prev => ({
      ...prev,
      parentEmails: [...prev.parentEmails, '']
    }));
  };

  const removeParentEmailField = (index: number) => {
    setInviteData(prev => ({
      ...prev,
      parentEmails: prev.parentEmails.filter((_, i) => i !== index)
    }));
  };

  const updateParentEmail = (index: number, value: string) => {
    setInviteData(prev => ({
      ...prev,
      parentEmails: prev.parentEmails.map((email, i) => i === index ? value : email)
    }));
  };

  const handleSendInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    setInviteLoading(true);
    setInviteError('');

    try {
      // Filter out empty parent emails
      const validParentEmails = inviteData.parentEmails.filter(email => email.trim() !== '');

      // Create invitation document
      const invitationRef = await addDoc(collection(db, 'invitations'), {
        teamId: teamId,
        playerEmail: inviteData.playerEmail.toLowerCase().trim(),
        parentEmails: validParentEmails.map(e => e.toLowerCase().trim()),
        invitedBy: currentUser.uid,
        invitedAt: Timestamp.now(),
        status: 'pending',
        playerJerseyNumber: inviteData.jerseyNumber || null,
        playerPosition: inviteData.position || null
      });

      // Get team info for email
      const teamDoc = await getDoc(doc(db, 'teams', teamId));
      const teamName = teamDoc.exists() ? teamDoc.data().name : 'the team';

      // Generate invite link with invitation ID
      const inviteLink = `${window.location.origin}?invite=${invitationRef.id}`;

      // Send emails (using EmailJS - you'll need to set this up)
      await sendInviteEmail(
        inviteData.playerEmail,
        currentUser.displayName,
        teamName,
        inviteLink,
        'player'
      );

      for (const parentEmail of validParentEmails) {
        await sendInviteEmail(
          parentEmail,
          currentUser.displayName,
          teamName,
          inviteLink,
          'parent'
        );
      }

      // Reset form and close modal
      setInviteData({
        playerEmail: '',
        parentEmails: [''],
        jerseyNumber: '',
        position: ''
      });
      setShowInviteModal(false);
      alert('Invitations sent successfully!');
    } catch (error) {
      console.error('Error sending invite:', error);
      setInviteError('Failed to send invite. Please try again.');
    } finally {
      setInviteLoading(false);
    }
  };

  // Email sending function (using EmailJS)
  const sendInviteEmail = async (
    toEmail: string,
    fromName: string,
    teamName: string,
    inviteLink: string,
    role: 'player' | 'parent'
  ) => {
    // You'll need to set up EmailJS account and get these IDs
    // Or use Firebase Cloud Functions with SendGrid/Mailgun
    
    const emailParams = {
      to_email: toEmail,
      from_name: fromName,
      team_name: teamName,
      invite_link: inviteLink,
      role: role
    };

    // Using fetch to EmailJS API (replace with your service)
    // For now, just log - you'll need to implement actual email service
    console.log('Sending email to:', toEmail, emailParams);
  };
  const { coaches, parents, players } = groupUsersByRole();

  const canEdit = currentUser?.role === 'admin' || currentUser?.role === 'coach';

  return (
    <div className="roster-container">
      <div className="roster-header">
        <h1>Team Roster</h1>
        {canEdit && (
          <button 
            className="invite-player-button"
            onClick={() => setShowInviteModal(true)}
          >
            + Invite Player
          </button>
        )}
      </div>

      {loading ? (
        <div className="loading-state">Loading roster...</div>
      ) : (
        <div className="roster-sections">
          {coaches.length > 0 && (
            <div className="roster-section">
              <h2 className="section-title">
                <span className="section-icon">🏆</span>
                Coaches & Staff
                <span className="count-badge">{coaches.length}</span>
              </h2>
              <div className="roster-grid">
                {coaches.map(coach => (
                  <div key={coach.uid} className="roster-card admin-card">
                    <div className="card-avatar">{coach.displayName.charAt(0)}</div>
                    <div className="card-info">
                      <h3>{coach.displayName}</h3>
                      <span className="card-role">{coach.teamRole === 'admin' ? 'Admin' : 'Coach'}</span>
                      <span className="card-email">{coach.email}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="roster-section">
            <h2 className="section-title">
              <span className="section-icon">⚽</span>
              Players
              <span className="count-badge">{players.length}</span>
            </h2>
            {players.length === 0 ? (
              <div className="empty-state">
                <p>No players added yet</p>
              </div>
            ) : (
              <div className="roster-grid">
                {players.map(player => (
                  <div key={player.uid} className="roster-card player-card">
                    {editingMemberId === player.memberId ? (
                      <div className="edit-player-form">
                        <div className="card-avatar player-avatar">
                          {player.displayName.charAt(0)}
                        </div>
                        <div className="card-info">
                          <h3>{player.displayName}</h3>
                          <div className="edit-fields">
                            <input
                              type="text"
                              value={editData.jerseyNumber}
                              onChange={(e) => setEditData({ ...editData, jerseyNumber: e.target.value })}
                              placeholder="Jersey #"
                              className="edit-input small"
                            />
                            <input
                              type="text"
                              value={editData.position}
                              onChange={(e) => setEditData({ ...editData, position: e.target.value })}
                              placeholder="Position"
                              className="edit-input"
                            />
                          </div>
                          <div className="edit-actions">
                            <button 
                              className="save-edit-btn"
                              onClick={() => handleSaveEdit(player.memberId)}
                            >
                              ✓ Save
                            </button>
                            <button 
                              className="cancel-edit-btn"
                              onClick={handleCancelEdit}
                            >
                              ✕ Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="card-avatar player-avatar">
                          {player.jerseyNumber || player.displayName.charAt(0)}
                        </div>
                        <div className="card-info">
                          <h3>{player.displayName}</h3>
                          {player.position && (
                            <span className="card-position">{player.position}</span>
                          )}
                          {player.jerseyNumber && (
                            <span className="card-number">#{player.jerseyNumber}</span>
                          )}
                          <span className="card-email">{player.email}</span>
                          {canEdit && (
                            <button 
                              className="edit-player-btn"
                              onClick={() => handleEditClick(player)}
                            >
                              ✏️ Edit
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="roster-section">
            <h2 className="section-title">
              <span className="section-icon">👨‍👩‍👧</span>
              Parents & Guardians
              <span className="count-badge">{parents.length}</span>
            </h2>
            {parents.length === 0 ? (
              <div className="empty-state">
                <p>No parents registered yet</p>
              </div>
            ) : (
              <div className="roster-grid">
                {parents.map(parent => (
                  <div key={parent.uid} className="roster-card parent-card">
                    <div className="card-avatar">{parent.displayName.charAt(0)}</div>
                    <div className="card-info">
                      <h3>{parent.displayName}</h3>
                      <span className="card-role">Parent</span>
                      <span className="card-email">{parent.email}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Invite Modal */}
      {showInviteModal && (
        <div className="modal-overlay" onClick={() => setShowInviteModal(false)}>
          <div className="modal-content invite-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Invite Player & Parents</h2>
              <button className="modal-close" onClick={() => setShowInviteModal(false)}>✕</button>
            </div>

            <form onSubmit={handleSendInvite} className="invite-form">
              {inviteError && <div className="error-message">{inviteError}</div>}

              <div className="form-section">
                <h3>Player Information</h3>
                
                <div className="form-group">
                  <label>Player Email *</label>
                  <input
                    type="email"
                    value={inviteData.playerEmail}
                    onChange={(e) => setInviteData({ ...inviteData, playerEmail: e.target.value })}
                    required
                    placeholder="player@email.com"
                  />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label>Jersey Number (Optional)</label>
                    <input
                      type="text"
                      value={inviteData.jerseyNumber}
                      onChange={(e) => setInviteData({ ...inviteData, jerseyNumber: e.target.value })}
                      placeholder="##"
                    />
                  </div>

                  <div className="form-group">
                    <label>Position (Optional)</label>
                    <input
                      type="text"
                      value={inviteData.position}
                      onChange={(e) => setInviteData({ ...inviteData, position: e.target.value })}
                      placeholder="e.g., Forward"
                    />
                  </div>
                </div>
              </div>

              <div className="form-section">
                <h3>Parent/Guardian Information</h3>
                
                {inviteData.parentEmails.map((email, index) => (
                  <div key={index} className="parent-email-row">
                    <div className="form-group" style={{ flex: 1 }}>
                      <label>Parent {index + 1} Email</label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => updateParentEmail(index, e.target.value)}
                        placeholder="parent@email.com"
                      />
                    </div>
                    {inviteData.parentEmails.length > 1 && (
                      <button
                        type="button"
                        className="remove-parent-btn"
                        onClick={() => removeParentEmailField(index)}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}

                <button
                  type="button"
                  className="add-parent-btn"
                  onClick={addParentEmailField}
                >
                  + Add Another Parent
                </button>
              </div>

              <div className="form-actions">
                <button 
                  type="button" 
                  onClick={() => setShowInviteModal(false)}
                  className="cancel-button"
                  disabled={inviteLoading}
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="submit-button"
                  disabled={inviteLoading}
                >
                  {inviteLoading ? 'Sending...' : 'Send Invitations'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MESSAGES COMPONENT
// ============================================================================

const Messages: React.FC<{ teamId: string }> = ({ teamId }) => {
  const { currentUser } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [showCompose, setShowCompose] = useState(false);
  const [teamUsers, setTeamUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'inbox' | 'sent'>('inbox');

  // Recipient search state
  const [recipientSearch, setRecipientSearch] = useState('');
  const [showRecipientDropdown, setShowRecipientDropdown] = useState(false);

  const [newMessage, setNewMessage] = useState({
    subject: '',
    content: '',
    recipientIds: [] as string[]
  });

  useEffect(() => {
    fetchMessages();
    fetchTeamUsers();
  }, [currentUser, teamId]);

  const fetchMessages = async () => {
    if (!currentUser || !teamId) return;

    try {
      const messagesRef = collection(db, 'messages');
      const q = query(
        messagesRef,
        where('teamId', '==', teamId),
        orderBy('createdAt', 'desc')
      );

      const snapshot = await getDocs(q);
      const messagesList = snapshot.docs
        .map(doc => ({
          id: doc.id,
          ...doc.data(),
          createdAt: doc.data().createdAt.toDate()
        })) as Message[];

      const userMessages = messagesList.filter(
        msg => msg.senderId === currentUser.uid || msg.recipientIds.includes(currentUser.uid)
      );

      setMessages(userMessages);
    } catch (error) {
      console.error('Error fetching messages:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchTeamUsers = async () => {
    if (!currentUser || !teamId) return;

    try {
      const teamMembersRef = collection(db, 'team_members');
      const membersQuery = query(
        teamMembersRef,
        where('teamId', '==', teamId)
      );

      const membersSnapshot = await getDocs(membersQuery);
      const memberData = membersSnapshot.docs.map(doc => ({
        userId: doc.data().userId,
        teamRole: doc.data().role as UserRole
      }));

      const userPromises = memberData
        .filter(member => member.userId !== currentUser.uid)
        .map(member => getDoc(doc(db, 'users', member.userId)));
      
      const userDocs = await Promise.all(userPromises);
      
      const users = userDocs
        .map((userDoc) => {
          if (userDoc.exists()) {
            const userData = userDoc.data() as User;
            const memberInfo = memberData.find(m => m.userId === userData.uid);
            return {
              ...userData,
              displayRole: memberInfo?.teamRole || userData.role
            };
          }
          return null;
        })
        .filter(user => user !== null) as any[];

      setTeamUsers(users);
    } catch (error) {
      console.error('Error fetching team users:', error);
    }
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    
    if (!currentUser) {
      console.error('No current user');
      return;
    }
    
    if (newMessage.recipientIds.length === 0) {
      console.error('No recipients selected');
      return;
    }

    try {
      const readStatus: { [userId: string]: boolean } = {};
      newMessage.recipientIds.forEach(id => {
        readStatus[id] = false;
      });

      await addDoc(collection(db, 'messages'), {
        subject: newMessage.subject,
        content: newMessage.content,
        senderId: currentUser.uid,
        senderName: currentUser.displayName,
        recipientIds: newMessage.recipientIds,
        teamId: teamId,
        createdAt: Timestamp.now(),
        read: readStatus
      });

      setNewMessage({ subject: '', content: '', recipientIds: [] });
      setRecipientSearch('');
      setShowCompose(false);
      await fetchMessages();
    } catch (error) {
      console.error('Error sending message:', error);
      alert('Failed to send message: ' + (error as Error).message);
    }
  };

  const handleSelectMessage = async (message: Message) => {
    setSelectedMessage(message);
    setShowCompose(false);

    if (message.recipientIds.includes(currentUser!.uid) && !message.read[currentUser!.uid]) {
      try {
        const messageRef = doc(db, 'messages', message.id);
        await updateDoc(messageRef, {
          [`read.${currentUser!.uid}`]: true
        });

        setMessages(messages.map(m => 
          m.id === message.id 
            ? { ...m, read: { ...m.read, [currentUser!.uid]: true } }
            : m
        ));
      } catch (error) {
        console.error('Error marking message as read:', error);
      }
    }
  };

  const addRecipient = (userId: string) => {
    if (!newMessage.recipientIds.includes(userId)) {
      setNewMessage(prev => ({
        ...prev,
        recipientIds: [...prev.recipientIds, userId]
      }));
    }
    setRecipientSearch('');
    setShowRecipientDropdown(false);
  };

  const removeRecipient = (userId: string) => {
    setNewMessage(prev => ({
      ...prev,
      recipientIds: prev.recipientIds.filter(id => id !== userId)
    }));
  };

  const selectAllRecipients = () => {
    setNewMessage(prev => ({
      ...prev,
      recipientIds: teamUsers.map(u => u.uid)
    }));
    setRecipientSearch('');
    setShowRecipientDropdown(false);
  };

  const getSelectedUsers = () => {
    return teamUsers.filter(u => newMessage.recipientIds.includes(u.uid));
  };

  const getFilteredUsers = () => {
    if (!recipientSearch) return teamUsers;
    
    const searchLower = recipientSearch.toLowerCase();
    return teamUsers.filter(u => 
      u.displayName.toLowerCase().includes(searchLower) ||
      u.email.toLowerCase().includes(searchLower) ||
      (u as any).displayRole.toLowerCase().includes(searchLower)
    );
  };

  // Add this helper function near the top of the Messages component, after the state declarations
  const getRecipientNames = (recipientIds: string[], expanded: boolean = false) => {
    const recipients = recipientIds
      .map(id => teamUsers.find(u => u.uid === id)?.displayName)
      .filter(Boolean);
    
    if (recipients.length === 0) return 'Unknown recipients';
    
    if (!expanded && recipients.length > 3) {
      const shown = recipients.slice(0, 3).join(', ');
      const remaining = recipients.length - 3;
      return `${shown} +${remaining} more`;
    }
    
    return recipients.join(', ');
  };

  // Add state for expanded recipients
  const [expandedMessageId, setExpandedMessageId] = useState<string | null>(null);

  const isUnread = (message: Message) => {
    return message.recipientIds.includes(currentUser!.uid) && 
           !message.read[currentUser!.uid];
  };

  const formatDate = (date: Date) => {
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  const inboxMessages = messages.filter(msg => msg.recipientIds.includes(currentUser!.uid));
  const sentMessages = messages.filter(msg => msg.senderId === currentUser!.uid);
  
  const displayMessages = activeTab === 'inbox' ? inboxMessages : sentMessages;
  const unreadCount = inboxMessages.filter(msg => isUnread(msg)).length;

  return (
    <div className="messages-container">
      <div className="messages-sidebar">
        <div className="sidebar-header">
          <h2>Messages</h2>
          <button 
            className="compose-button"
            onClick={() => {
              setShowCompose(true);
              setSelectedMessage(null);
            }}
          >
            ✏️ Compose
          </button>
        </div>

        <div className="messages-tabs">
          <button 
            className={`messages-tab ${activeTab === 'inbox' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('inbox');
              setSelectedMessage(null);
              setShowCompose(false);
            }}
          >
            📥 Inbox
            {unreadCount > 0 && (
              <span className="unread-badge">{unreadCount}</span>
            )}
          </button>
          <button 
            className={`messages-tab ${activeTab === 'sent' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('sent');
              setSelectedMessage(null);
              setShowCompose(false);
            }}
          >
            📤 Sent
          </button>
        </div>

        {loading ? (
          <div className="loading-state">Loading messages...</div>
        ) : displayMessages.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">✉️</span>
            <p>No {activeTab === 'inbox' ? 'received' : 'sent'} messages yet</p>
          </div>
        ) : (
          <div className="messages-list">
            {displayMessages.map(message => (
              <div
                key={message.id}
                className={`message-item ${selectedMessage?.id === message.id ? 'active' : ''} ${activeTab === 'inbox' && isUnread(message) ? 'unread' : ''}`}
                onClick={() => handleSelectMessage(message)}
              >
                <div className="message-item-header">
                  <span className="message-sender">
                    {activeTab === 'inbox' 
                      ? message.senderName
                      : getRecipientNames(message.recipientIds, false)
                    }
                  </span>
                  <span className="message-time">{formatDate(message.createdAt)}</span>
                </div>
                <div className="message-subject">
                  {activeTab === 'inbox' && isUnread(message) && (
                    <span className="unread-dot">●</span>
                  )}
                  {message.subject}
                </div>
                <div className="message-preview">{message.content}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="messages-content">
        {showCompose ? (
          <div className="compose-view">
            <h2>New Message</h2>
            <form onSubmit={handleSendMessage} className="compose-form">
              <div className="form-group">
                <label>To:</label>
                
                {/* Selected Recipients Pills */}
                <div className="recipients-pills-container">
                  {getSelectedUsers().map(user => (
                    <div key={user.uid} className="recipient-pill">
                      <span className="recipient-pill-name">{user.displayName}</span>
                      <button
                        type="button"
                        className="recipient-pill-remove"
                        onClick={() => removeRecipient(user.uid)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  
                  {/* Search Input */}
                  <div className="recipient-search-wrapper">
                    <input
                      type="text"
                      className="recipient-search-input"
                      placeholder={newMessage.recipientIds.length === 0 ? "Search team members..." : ""}
                      value={recipientSearch}
                      onChange={(e) => {
                        setRecipientSearch(e.target.value);
                        setShowRecipientDropdown(true);
                      }}
                      onFocus={() => setShowRecipientDropdown(true)}
                    />
                    
                    {/* Dropdown with search results */}
                    {showRecipientDropdown && (
                      <div className="recipient-dropdown">
                        <div className="recipient-dropdown-header">
                          <button
                            type="button"
                            className="select-all-button-dropdown"
                            onClick={selectAllRecipients}
                          >
                            Select All ({teamUsers.length})
                          </button>
                          <button
                            type="button"
                            className="close-dropdown-button"
                            onClick={() => setShowRecipientDropdown(false)}
                          >
                            ✕
                          </button>
                        </div>
                        
                        <div className="recipient-dropdown-list">
                          {getFilteredUsers().length === 0 ? (
                            <div className="recipient-dropdown-empty">
                              No team members found
                            </div>
                          ) : (
                            getFilteredUsers().map(user => {
                              const isSelected = newMessage.recipientIds.includes(user.uid);
                              return (
                                <div
                                  key={user.uid}
                                  className={`recipient-dropdown-item ${isSelected ? 'selected' : ''}`}
                                  onClick={() => !isSelected && addRecipient(user.uid)}
                                >
                                  <div className="recipient-dropdown-avatar">
                                    {user.displayName.charAt(0)}
                                  </div>
                                  <div className="recipient-dropdown-info">
                                    <span className="recipient-dropdown-name">
                                      {user.displayName}
                                    </span>
                                    <span className="recipient-dropdown-role">
                                      {(user as any).displayRole} • {user.email}
                                    </span>
                                  </div>
                                  {isSelected && (
                                    <span className="recipient-dropdown-check">✓</span>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="form-group">
                <label>Subject</label>
                <input
                  type="text"
                  value={newMessage.subject}
                  onChange={(e) => setNewMessage({ ...newMessage, subject: e.target.value })}
                  required
                  placeholder="Message subject"
                />
              </div>

              <div className="form-group">
                <label>Message</label>
                <textarea
                  value={newMessage.content}
                  onChange={(e) => setNewMessage({ ...newMessage, content: e.target.value })}
                  required
                  placeholder="Type your message here..."
                  rows={10}
                />
              </div>

              <div className="form-actions">
                <button 
                  type="button" 
                  onClick={() => {
                    setShowCompose(false);
                    setNewMessage({ subject: '', content: '', recipientIds: [] });
                    setRecipientSearch('');
                  }}
                  className="cancel-button"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="send-button"
                  disabled={newMessage.recipientIds.length === 0}
                >
                  Send Message
                </button>
              </div>
            </form>
          </div>
        ) : selectedMessage ? (
          <div className="message-view">
            <div className="message-header">
              <h2>{selectedMessage.subject}</h2>
              <div className="message-meta">
                <span className="message-from">
                  {activeTab === 'inbox' ? (
                    `From: ${selectedMessage.senderName}`
                  ) : (
                    <div className="message-recipients-container">
                      <span className="message-label">To: </span>
                      <span className="message-recipients">
                        {getRecipientNames(
                          selectedMessage.recipientIds, 
                          expandedMessageId === selectedMessage.id
                        )}
                      </span>
                      {selectedMessage.recipientIds.length > 3 && (
                        <button
                          type="button"
                          className="show-more-button"
                          onClick={() => setExpandedMessageId(
                            expandedMessageId === selectedMessage.id ? null : selectedMessage.id
                          )}
                        >
                          {expandedMessageId === selectedMessage.id ? 'Show less' : 'Show more'}
                        </button>
                      )}
                    </div>
                  )}
                </span>
                <span className="message-date">
                  {selectedMessage.createdAt.toLocaleString('en-US', {
                    month: 'long',
                    day: 'numeric',
                    year: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit'
                  })}
                </span>
              </div>
            </div>
            <div className="message-body">
              {selectedMessage.content}
            </div>
          </div>
        ) : (
          <div className="no-message-selected">
            <span className="empty-icon">✉️</span>
            <p>Select a message to read</p>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// MAIN APP
// ============================================================================

const AppContent: React.FC = () => {
  const { currentUser, logout } = useAuth();
  const [currentPage, setCurrentPage] = useState('home');
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [showProfile, setShowProfile] = useState(false);

  if (!currentUser) {
    return <Login />;
  }

  if (!selectedTeamId) {
    return <TeamSelector onTeamSelect={setSelectedTeamId} />;
  }

  const handleBackToTeams = () => {
    setSelectedTeamId(null);
    setCurrentPage('home');
  };

  const getPageTitle = () => {
    if (showProfile) return 'Profile';
    switch (currentPage) {
      case 'home':
        return 'Home';
      case 'schedule':
        return 'Schedule';
      case 'roster':
        return 'Roster';
      case 'messages':
        return 'Messages';
      case 'teams':
        return 'Teams';
      default:
        return 'Home';
    }
  };

  const handleNavigate = (page: string) => {
    setCurrentPage(page);
    setShowProfile(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderPage = () => {
    if (showProfile) {
      return <Profile onClose={() => setShowProfile(false)} teamId={selectedTeamId} />;
    }

    switch (currentPage) {
      case 'home':
        return <Home teamId={selectedTeamId} />;
      case 'schedule':
        return <Schedule teamId={selectedTeamId} />;
      case 'roster':
        return <Roster teamId={selectedTeamId} />;
      case 'messages':
        return <Messages teamId={selectedTeamId} />;
      case 'teams':
        return currentUser?.role === 'admin' ? <TeamsRecords /> : <Home teamId={selectedTeamId} />;
      default:
        return <Home teamId={selectedTeamId} />;
    }
  };

  return (
    <div className="app-layout">
      <div className="mobile-header">
        <div className="mobile-header-left">
          <button onClick={handleBackToTeams} className="back-to-teams-btn">
            ←
          </button>
          <span className="mobile-header-title">{getPageTitle()}</span>
        </div>
        <button onClick={logout} className="mobile-logout-btn">
          Sign Out
        </button>
      </div>
      <Navigation 
        currentPage={showProfile ? 'profile' : currentPage}
        onNavigate={handleNavigate}
        onBackToTeams={handleBackToTeams}
        onProfileClick={() => setShowProfile(true)}
        teamId={selectedTeamId}
      />
      <main className="app-main">
        {renderPage()}
      </main>
    </div>
  );
};

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;