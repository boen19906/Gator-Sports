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
  doc,
  Timestamp
} from 'firebase/firestore';
import { auth, db } from './firebase';
import './App.css';

// ============================================================================
// TYPES
// ============================================================================

type UserRole = 'admin' | 'parent' | 'player';

// 1. TEAMS collection
interface Team {
  id: string;
  name: string;
  sport: string;
  createdAt: Date;
  createdBy: string; // admin who created the team
}

// 2. USERS collection (already exists, but simplified)
interface User {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  teamId: string; // references team
  createdAt: Date;
  // Player-specific fields (only if role is 'player')
  jerseyNumber?: string;
  position?: string;
  parentIds?: string[]; // array of user UIDs who are parents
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
}

interface Availability {
  id: string;
  eventId: string;
  userId: string;
  playerId?: string;
  status: 'available' | 'unavailable' | 'maybe';
  updatedAt: Date;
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
  signup: (email: string, password: string, displayName: string, role: UserRole, teamId: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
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
    role: UserRole, 
    teamId: string,
    jerseyNumber?: string,
    position?: string
  ) => {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    const user = userCredential.user;
  
    const userData: any = {
      uid: user.uid,
      email: email,
      displayName: displayName,
      role: role,
      teamId: teamId,
      createdAt: new Date()
    };
  
    // Add player-specific fields if role is player
    if (role === 'player') {
      userData.jerseyNumber = jerseyNumber || '';
      userData.position = position || '';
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
    logout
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
  const [teamId, setTeamId] = useState('');
  const [jerseyNumber, setJerseyNumber] = useState('');
  const [position, setPosition] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { login, signup } = useAuth();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (isSignup) {
        await signup(email, password, displayName, role, teamId);
      } else {
        await login(email, password);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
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
                  <option value="admin">Coach/Admin</option>
                </select>
              </div>

              {role === 'player' && (
                <>
                  <div className="form-group">
                    <label htmlFor="jerseyNumber">Jersey Number (Optional)</label>
                    <input
                      id="jerseyNumber"
                      type="text"
                      value={jerseyNumber}
                      onChange={(e) => setJerseyNumber(e.target.value)}
                      placeholder="##"
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="position">Position (Optional)</label>
                    <input
                      id="position"
                      type="text"
                      value={position}
                      onChange={(e) => setPosition(e.target.value)}
                      placeholder="e.g. Forward, Guard"
                    />
                  </div>
                </>
              )}

              <div className="form-group">
                <label htmlFor="teamId">Team ID</label>
                <input
                  id="teamId"
                  type="text"
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  required
                  placeholder="Enter your team ID"
                />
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
// NAVIGATION COMPONENT
// ============================================================================

interface NavigationProps {
  currentPage: string;
  onNavigate: (page: string) => void;
}

const Navigation: React.FC<NavigationProps> = ({ currentPage, onNavigate }) => {
  const { currentUser, logout } = useAuth();

  const navItems = [
    { id: 'home', label: 'Home', icon: '🏠' },
    { id: 'schedule', label: 'Schedule', icon: '📅' },
    { id: 'roster', label: 'Roster', icon: '👥' },
    { id: 'messages', label: 'Messages', icon: '✉️' }
  ];

  return (
    <nav className="navigation">
      <div className="nav-brand">
        <h2>Gator Sports</h2>
        <span className="user-badge">{currentUser?.role}</span>
      </div>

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
        <div className="user-info">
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
// HOME COMPONENT
// ============================================================================

const Home: React.FC = () => {
  const { currentUser } = useAuth();
  const [upcomingEvents, setUpcomingEvents] = useState<Event[]>([]);
  const [allAvailabilities, setAllAvailabilities] = useState<Availability[]>([]);
  const [teamUsers, setTeamUsers] = useState<{ [uid: string]: User }>({});
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [showEventDetail, setShowEventDetail] = useState(false);
  const [isEditingEvent, setIsEditingEvent] = useState(false);
  const [loading, setLoading] = useState(true);

  const [editEvent, setEditEvent] = useState({
    title: '',
    type: 'practice' as 'game' | 'practice' | 'other',
    date: '',
    time: '',
    location: '',
    description: ''
  });

  useEffect(() => {
    fetchUpcomingEvents();
    fetchTeamUsers();
  }, [currentUser]);

  const fetchTeamUsers = async () => {
    if (!currentUser) return;

    try {
      const usersRef = collection(db, 'users');
      const q = query(
        usersRef,
        where('teamId', '==', currentUser.teamId)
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
        where('teamId', '==', currentUser.teamId),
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
    if (currentUser?.role === 'admin') {
      setSelectedEvent(event);
      setShowEventDetail(true);
      setIsEditingEvent(false);
      
      // Prepare edit form with current event data
      const eventDate = new Date(event.date);
      setEditEvent({
        title: event.title,
        type: event.type,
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
            <span className="stat-label">Your Role</span>
            <span className="stat-value">{currentUser?.role}</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon">📊</div>
          <div className="stat-content">
            <span className="stat-label">Team ID</span>
            <span className="stat-value">{currentUser?.teamId}</span>
          </div>
        </div>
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
                    <h3>Event Details</h3>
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
                      className="edit-event-button"
                      onClick={() => setIsEditingEvent(true)}
                    >
                      ✏️ Edit Event
                    </button>
                  </div>
                </>
              ) : (
                <form onSubmit={handleUpdateEvent} className="edit-event-form">
                  <div className="form-row">
                    <div className="form-group">
                      <label>Event Title</label>
                      <input
                        type="text"
                        value={editEvent.title}
                        onChange={(e) => setEditEvent({ ...editEvent, title: e.target.value })}
                        required
                      />
                    </div>

                    <div className="form-group">
                      <label>Type</label>
                      <select
                        value={editEvent.type}
                        onChange={(e) => setEditEvent({ ...editEvent, type: e.target.value as any })}
                      >
                        <option value="practice">Practice</option>
                        <option value="game">Game</option>
                        <option value="other">Other</option>
                      </select>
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

const Schedule: React.FC = () => {
  const { currentUser } = useAuth();
  const [events, setEvents] = useState<Event[]>([]);
  const [availabilities, setAvailabilities] = useState<{ [eventId: string]: Availability }>({});
  const [allAvailabilities, setAllAvailabilities] = useState<Availability[]>([]);
  const [teamUsers, setTeamUsers] = useState<{ [uid: string]: User }>({});
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [showEventDetail, setShowEventDetail] = useState(false);
  const [isEditingEvent, setIsEditingEvent] = useState(false);
  const [loading, setLoading] = useState(true);

  const [newEvent, setNewEvent] = useState({
    title: '',
    type: 'practice' as 'game' | 'practice' | 'other',
    date: '',
    time: '',
    location: '',
    description: ''
  });

  const [editEvent, setEditEvent] = useState({
    title: '',
    type: 'practice' as 'game' | 'practice' | 'other',
    date: '',
    time: '',
    location: '',
    description: ''
  });

  useEffect(() => {
    fetchEvents();
    fetchTeamUsers();
  }, [currentUser]);

  const fetchTeamUsers = async () => {
    if (!currentUser) return;

    try {
      const usersRef = collection(db, 'users');
      const q = query(
        usersRef,
        where('teamId', '==', currentUser.teamId)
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

  const fetchEvents = async () => {
    if (!currentUser) return;

    try {
      const eventsRef = collection(db, 'events');
      const q = query(
        eventsRef,
        where('teamId', '==', currentUser.teamId),
        orderBy('date', 'asc')
      );

      const snapshot = await getDocs(q);
      const eventsList = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        date: doc.data().date.toDate(),
        endDate: doc.data().endDate?.toDate()
      })) as Event[];

      setEvents(eventsList);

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
      if (currentUser.role === 'admin') {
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

  const handleAddEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    try {
      const dateTime = new Date(`${newEvent.date}T${newEvent.time}`);
      
      await addDoc(collection(db, 'events'), {
        title: newEvent.title,
        type: newEvent.type,
        date: Timestamp.fromDate(dateTime),
        location: newEvent.location,
        description: newEvent.description,
        teamId: currentUser.teamId,
        createdBy: currentUser.uid,
        createdAt: Timestamp.now()
      });

      setNewEvent({
        title: '',
        type: 'practice',
        date: '',
        time: '',
        location: '',
        description: ''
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

  const handleAvailability = async (eventId: string, status: 'available' | 'unavailable' | 'maybe') => {
    if (!currentUser) return;

    try {
      const existing = availabilities[eventId];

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

      fetchEvents();
    } catch (error) {
      console.error('Error updating availability:', error);
    }
  };

  const handleEventClick = (event: Event) => {
    if (currentUser?.role === 'admin') {
      setSelectedEvent(event);
      setShowEventDetail(true);
      setIsEditingEvent(false);
      
      // Prepare edit form with current event data
      const eventDate = new Date(event.date);
      setEditEvent({
        title: event.title,
        type: event.type,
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

  return (
    <div className="schedule-container">
      <div className="schedule-header">
        <h1>Schedule</h1>
        {currentUser?.role === 'admin' && (
          <button 
            className="add-event-button"
            onClick={() => setShowAddEvent(!showAddEvent)}
          >
            {showAddEvent ? 'Cancel' : '+ Add Event'}
          </button>
        )}
      </div>

      {showAddEvent && currentUser?.role === 'admin' && (
        <form onSubmit={handleAddEvent} className="add-event-form">
          <div className="form-row">
            <div className="form-group">
              <label>Event Title</label>
              <input
                type="text"
                value={newEvent.title}
                onChange={(e) => setNewEvent({ ...newEvent, title: e.target.value })}
                required
                placeholder="Practice, Game vs..."
              />
            </div>

            <div className="form-group">
              <label>Type</label>
              <select
                value={newEvent.type}
                onChange={(e) => setNewEvent({ ...newEvent, type: e.target.value as any })}
              >
                <option value="practice">Practice</option>
                <option value="game">Game</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>Date</label>
              <input
                type="date"
                value={newEvent.date}
                onChange={(e) => setNewEvent({ ...newEvent, date: e.target.value })}
                required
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

          <button type="submit" className="submit-button">Create Event</button>
        </form>
      )}

      {loading ? (
        <div className="loading-state">Loading schedule...</div>
      ) : events.length === 0 ? (
        <div className="empty-state">
          <span className="empty-icon">📅</span>
          <p>No events scheduled yet</p>
        </div>
      ) : (
        <div className="events-calendar">
          {events.map(event => {
            const availability = availabilities[event.id];
            const upcoming = isUpcoming(event.date);
            const isAdmin = currentUser?.role === 'admin';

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
      )}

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
                      className="edit-event-button"
                      onClick={() => setIsEditingEvent(true)}
                    >
                      ✏️ Edit Event
                    </button>
                  </div>
                </>
              ) : (
                <form onSubmit={handleUpdateEvent} className="edit-event-form">
                  <div className="form-row">
                    <div className="form-group">
                      <label>Event Title</label>
                      <input
                        type="text"
                        value={editEvent.title}
                        onChange={(e) => setEditEvent({ ...editEvent, title: e.target.value })}
                        required
                      />
                    </div>

                    <div className="form-group">
                      <label>Type</label>
                      <select
                        value={editEvent.type}
                        onChange={(e) => setEditEvent({ ...editEvent, type: e.target.value as any })}
                      >
                        <option value="practice">Practice</option>
                        <option value="game">Game</option>
                        <option value="other">Other</option>
                      </select>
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

const Roster: React.FC = () => {
  const { currentUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchRoster();
  }, [currentUser]);

  const fetchRoster = async () => {
    if (!currentUser) return;

    try {
      const usersRef = collection(db, 'users');
      const usersQuery = query(
        usersRef,
        where('teamId', '==', currentUser.teamId)
      );

      const usersSnapshot = await getDocs(usersQuery);
      const usersList = usersSnapshot.docs.map(doc => doc.data() as User);

      setUsers(usersList);
    } catch (error) {
      console.error('Error fetching roster:', error);
    } finally {
      setLoading(false);
    }
  };

  const groupUsersByRole = () => {
    const admins = users.filter(u => u.role === 'admin');
    const parents = users.filter(u => u.role === 'parent');
    const players = users.filter(u => u.role === 'player');

    return { admins, parents, players };
  };

  const { admins, parents, players } = groupUsersByRole();

  return (
    <div className="roster-container">
      <div className="roster-header">
        <h1>Team Roster</h1>
      </div>

      {loading ? (
        <div className="loading-state">Loading roster...</div>
      ) : (
        <div className="roster-sections">
          <div className="roster-section">
            <h2 className="section-title">
              <span className="section-icon">🏆</span>
              Coaches & Admins
              <span className="count-badge">{admins.length}</span>
            </h2>
            {admins.length === 0 ? (
              <div className="empty-state">
                <p>No coaches/admins yet</p>
              </div>
            ) : (
              <div className="roster-grid">
                {admins.map(admin => (
                  <div key={admin.uid} className="roster-card admin-card">
                    <div className="card-avatar">{admin.displayName.charAt(0)}</div>
                    <div className="card-info">
                      <h3>{admin.displayName}</h3>
                      <span className="card-role">Coach/Admin</span>
                      <span className="card-email">{admin.email}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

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
                    </div>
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
    </div>
  );
};

// ============================================================================
// MESSAGES COMPONENT
// ============================================================================

const Messages: React.FC = () => {
  const { currentUser } = useAuth();
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [showCompose, setShowCompose] = useState(false);
  const [teamUsers, setTeamUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'inbox' | 'sent'>('inbox');

  const [newMessage, setNewMessage] = useState({
    subject: '',
    content: '',
    recipientIds: [] as string[]
  });

  useEffect(() => {
    fetchMessages();
    fetchTeamUsers();
  }, [currentUser]);

  const fetchMessages = async () => {
    if (!currentUser) return;

    try {
      const messagesRef = collection(db, 'messages');
      const q = query(
        messagesRef,
        where('teamId', '==', currentUser.teamId),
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
    if (!currentUser) return;

    try {
      const usersRef = collection(db, 'users');
      const q = query(
        usersRef,
        where('teamId', '==', currentUser.teamId)
      );

      const snapshot = await getDocs(q);
      const users = snapshot.docs
        .map(doc => ({ ...doc.data() } as User))
        .filter(u => u.uid !== currentUser.uid);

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
        teamId: currentUser.teamId,
        createdAt: Timestamp.now(),
        read: readStatus
      });

      setNewMessage({ subject: '', content: '', recipientIds: [] });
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

  const toggleRecipient = (userId: string) => {
    setNewMessage(prev => ({
      ...prev,
      recipientIds: prev.recipientIds.includes(userId)
        ? prev.recipientIds.filter(id => id !== userId)
        : [...prev.recipientIds, userId]
    }));
  };

  const selectAllRecipients = () => {
    setNewMessage(prev => ({
      ...prev,
      recipientIds: teamUsers.map(u => u.uid)
    }));
  };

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

  // Filter messages based on active tab
  const inboxMessages = messages.filter(msg => msg.recipientIds.includes(currentUser!.uid));
  const sentMessages = messages.filter(msg => msg.senderId === currentUser!.uid);
  
  const displayMessages = activeTab === 'inbox' ? inboxMessages : sentMessages;

  // Count unread messages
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
                      : `To: ${message.recipientIds.length} recipient${message.recipientIds.length !== 1 ? 's' : ''}`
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
                <label>Recipients</label>
                <div className="recipients-controls">
                  <button
                    type="button"
                    onClick={selectAllRecipients}
                    className="select-all-button"
                  >
                    Select All
                  </button>
                  <span className="selected-count">
                    {newMessage.recipientIds.length} selected
                  </span>
                </div>
                <div className="recipients-list">
                  {teamUsers.map(user => (
                    <label key={user.uid} className="recipient-checkbox">
                      <input
                        type="checkbox"
                        checked={newMessage.recipientIds.includes(user.uid)}
                        onChange={() => toggleRecipient(user.uid)}
                      />
                      <span className="recipient-name">
                        {user.displayName}
                        <span className="recipient-role">{user.role}</span>
                      </span>
                    </label>
                  ))}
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
                  onClick={() => setShowCompose(false)}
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
                  {activeTab === 'inbox' 
                    ? `From: ${selectedMessage.senderName}`
                    : `To: ${selectedMessage.recipientIds.length} recipient${selectedMessage.recipientIds.length !== 1 ? 's' : ''}`
                  }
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

  if (!currentUser) {
    return <Login />;
  }

  const getPageTitle = () => {
    switch (currentPage) {
      case 'home':
        return 'Home';
      case 'schedule':
        return 'Schedule';
      case 'roster':
        return 'Roster';
      case 'messages':
        return 'Messages';
      default:
        return 'Home';
    }
  };

  const handleNavigate = (page: string) => {
    setCurrentPage(page);
    // Scroll to top when navigating
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderPage = () => {
    switch (currentPage) {
      case 'home':
        return <Home />;
      case 'schedule':
        return <Schedule />;
      case 'roster':
        return <Roster />;
      case 'messages':
        return <Messages />;
      default:
        return <Home />;
    }
  };

  return (
    <div className="app-layout">
      <div className="mobile-header">
        <div className="mobile-header-left">
          <span className="mobile-header-title">{getPageTitle()}</span>
        </div>
        <button onClick={logout} className="mobile-logout-btn">
          Sign Out
        </button>
      </div>
      <Navigation currentPage={currentPage} onNavigate={handleNavigate} />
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