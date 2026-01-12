/**
 * Import function triggers from their respective submodules:
 *
 * import {onCall} from "firebase-functions/v2/https";
 * import {onDocumentWritten} from "firebase-functions/v2/firestore";
 *
 * See a full list of supported triggers at https://firebase.google.com/docs/functions
 */
/*
import {setGlobalOptions} from "firebase-functions/v2";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {onDocumentCreated} from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";
import {Resend} from "resend";

// Initialize Firebase Admin
admin.initializeApp();

// For cost control, you can set the maximum number of containers that can be
// running at the same time.
setGlobalOptions({maxInstances: 10});

// Example function (commented out)
// export const helloWorld = onRequest((request, response) => {
//   logger.info("Hello logs!", {structuredData: true});
//   response.send("Hello from Firebase!");
// });

/**
 * Scheduled function that runs every hour to send event reminders
 * Sends emails to team members 24 hours before an event
 */

/*
export const sendEventReminders = onSchedule(
  {
    schedule: "every 1 hours",
    timeZone: "America/Los_Angeles", // Change to your timezone
    secrets: ["RESEND_API_KEY"],
  },
  async (event) => {
    logger.info("Checking for events needing reminders...");

    // Initialize Resend with the API key
    const resend = new Resend(process.env.RESEND_API_KEY);

    const now = new Date();
    const twentyFourHoursFromNow = new Date(
      now.getTime() + 24 * 60 * 60 * 1000
    );
    const twentyFiveHoursFromNow = new Date(
      now.getTime() + 25 * 60 * 60 * 1000
    );

    try {
      // Get all events that are between 24-25 hours away and haven't sent reminder
      const eventsSnapshot = await admin
        .firestore()
        .collection("events")
        .where(
          "date",
          ">=",
          admin.firestore.Timestamp.fromDate(twentyFourHoursFromNow)
        )
        .where(
          "date",
          "<=",
          admin.firestore.Timestamp.fromDate(twentyFiveHoursFromNow)
        )
        .where("reminderSent", "==", false)
        .get();

      logger.info(`Found ${eventsSnapshot.size} events needing reminders`);

      // Process each event
      const reminderPromises = eventsSnapshot.docs.map(async (eventDoc) => {
        const event = eventDoc.data();
        const eventId = eventDoc.id;

        try {
          // Get all team members for this event
          const teamMembersSnapshot = await admin
            .firestore()
            .collection("team_members")
            .where("teamId", "==", event.teamId)
            .get();

          // Get user details for each team member
          const userIds = teamMembersSnapshot.docs.map(
            (doc) => doc.data().userId
          );
          const userPromises = userIds.map((userId) =>
            admin.firestore().collection("users").doc(userId).get()
          );
          const userDocs = await Promise.all(userPromises);

          // Get team details
          const teamDoc = await admin
            .firestore()
            .collection("teams")
            .doc(event.teamId)
            .get();

          const teamData = teamDoc.data();

          // Send email to each team member
          const emailPromises = userDocs.map(async (userDoc) => {
            if (!userDoc.exists) return;

            const user = userDoc.data();
            if (!user) return;

            const eventDate = event.date.toDate();

            // Format date nicely
            const dateStr = eventDate.toLocaleDateString("en-US", {
              weekday: "long",
              year: "numeric",
              month: "long",
              day: "numeric",
            });

            const timeStr = eventDate.toLocaleTimeString("en-US", {
              hour: "numeric",
              minute: "2-digit",
            });

            try {
              await resend.emails.send({
                from: "onboarding@resend.dev",
                to: user.email,
                subject: `Reminder: ${event.title} tomorrow at ${timeStr}`,
                html: `
                  <!DOCTYPE html>
                  <html>
                    <head>
                      <style>
                        body {
                          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                          line-height: 1.6;
                          color: #202124;
                          max-width: 600px;
                          margin: 0 auto;
                          padding: 20px;
                        }
                        .header {
                          background: linear-gradient(135deg, #0B5394 0%, #1C3664 100%);
                          color: white;
                          padding: 30px;
                          border-radius: 12px 12px 0 0;
                          text-align: center;
                        }
                        .content {
                          background: white;
                          padding: 30px;
                          border: 1px solid #e8eaed;
                          border-top: none;
                          border-radius: 0 0 12px 12px;
                        }
                        .event-badge {
                          display: inline-block;
                          padding: 6px 12px;
                          background: #FEF3D9;
                          color: #D4950F;
                          border-radius: 6px;
                          font-size: 12px;
                          font-weight: 700;
                          text-transform: uppercase;
                          letter-spacing: 0.5px;
                          margin-bottom: 15px;
                        }
                        .event-details {
                          background: #f8f9fa;
                          padding: 20px;
                          border-radius: 8px;
                          margin: 20px 0;
                        }
                        .detail-row {
                          display: flex;
                          margin: 10px 0;
                        }
                        .detail-icon {
                          margin-right: 10px;
                          font-size: 18px;
                        }
                        .footer {
                          text-align: center;
                          margin-top: 30px;
                          color: #5f6368;
                          font-size: 14px;
                        }
                      </style>
                    </head>
                    <body>
                      <div class="header">
                        <h1 style="margin: 0; font-size: 28px;">🏆 Event Reminder</h1>
                      </div>
                      <div class="content">
                        <p>Hi ${user.displayName},</p>
                        <p>This is a friendly reminder about your upcoming event tomorrow!</p>
                        
                        <div class="event-badge">${event.type}</div>
                        
                        <h2 style="color: #0B5394; margin: 20px 0 10px 0;">${event.title}</h2>
                        
                        <div class="event-details">
                          <div class="detail-row">
                            <span class="detail-icon">📅</span>
                            <div><strong>Date:</strong> ${dateStr}</div>
                          </div>
                          <div class="detail-row">
                            <span class="detail-icon">🕐</span>
                            <div><strong>Time:</strong> ${timeStr}</div>
                          </div>
                          <div class="detail-row">
                            <span class="detail-icon">📍</span>
                            <div><strong>Location:</strong> ${event.location}</div>
                          </div>
                          ${
  event.description ?
    `
                            <div class="detail-row" style="margin-top: 15px;">
                              <span class="detail-icon">📝</span>
                              <div>
                                <strong>Details:</strong><br/>
                                ${event.description}
                              </div>
                            </div>
                          ` :
    ""
}
                        </div>

                        <p style="margin-top: 20px;">
                          <strong>Team:</strong> ${teamData?.name || "Your Team"}
                        </p>

                        <p style="color: #5f6368; font-size: 14px; margin-top: 20px;">
                          Don't forget to update your availability in the app if you haven't already!
                        </p>

                        <div class="footer">
                          <p>This is an automated reminder from Gator Sports</p>
                          <p style="font-size: 12px; color: #80868b;">
                            You're receiving this because you're a member of ${
  teamData?.name || "this team"
}
                          </p>
                        </div>
                      </div>
                    </body>
                  </html>
                `,
              });

              logger.info(`Sent reminder to ${user.email} for event ${eventId}`);
            } catch (emailError) {
              logger.error(`Failed to send email to ${user.email}:`, emailError);
            }
          });

          await Promise.all(emailPromises);

          // Mark event as reminder sent
          await admin
            .firestore()
            .collection("events")
            .doc(eventId)
            .update({
              reminderSent: true,
              reminderSentAt: admin.firestore.FieldValue.serverTimestamp(),
            });

          logger.info(`Successfully sent reminders for event ${eventId}`);
        } catch (error) {
          logger.error(`Error processing event ${eventId}:`, error);
        }
      });

      await Promise.all(reminderPromises);
      logger.info("Finished sending event reminders");
    } catch (error) {
      logger.error("Error in sendEventReminders:", error);
    }
  }
);

/**
 * Triggered function that sends email when a new message is created
 * Notifies all recipients that they received a new message
 */
/*
export const sendMessageNotification = onDocumentCreated(
  {
    document: "messages/{messageId}",
    secrets: ["RESEND_API_KEY"],
  },
  async (event) => {
    const messageData = event.data?.data();
    if (!messageData) {
      logger.error("No message data found");
      return;
    }

    logger.info(`Processing message notification for message: ${event.params.messageId}`);

    // Initialize Resend
    const resend = new Resend(process.env.RESEND_API_KEY);

    try {
      // Get sender information
      const senderDoc = await admin
        .firestore()
        .collection("users")
        .doc(messageData.senderId)
        .get();

      const senderName = senderDoc.exists ?
        senderDoc.data()?.displayName || "Someone" :
        "Someone";

      // Get team information
      const teamDoc = await admin
        .firestore()
        .collection("teams")
        .doc(messageData.teamId)
        .get();

      const teamName = teamDoc.exists ?
        teamDoc.data()?.name || "Your Team" :
        "Your Team";

      // Get all recipient user documents
      const recipientPromises = messageData.recipientIds.map((userId: string) =>
        admin.firestore().collection("users").doc(userId).get()
      );

      const recipientDocs = await Promise.all(recipientPromises);

      // Send email to each recipient
      const emailPromises = recipientDocs.map(async (recipientDoc) => {
        if (!recipientDoc.exists) return;

        const recipient = recipientDoc.data();
        if (!recipient) return;

        try {
          await resend.emails.send({
            from: "onboarding@resend.dev",
            to: recipient.email,
            subject: `New message from ${senderName} - ${teamName}`,
            html: `
              <!DOCTYPE html>
              <html>
                <head>
                  <style>
                    body {
                      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                      line-height: 1.6;
                      color: #202124;
                      max-width: 600px;
                      margin: 0 auto;
                      padding: 20px;
                    }
                    .header {
                      background: linear-gradient(135deg, #0B5394 0%, #1C3664 100%);
                      color: white;
                      padding: 30px;
                      border-radius: 12px 12px 0 0;
                      text-align: center;
                    }
                    .content {
                      background: white;
                      padding: 30px;
                      border: 1px solid #e8eaed;
                      border-top: none;
                      border-radius: 0 0 12px 12px;
                    }
                    .message-box {
                      background: #f8f9fa;
                      padding: 20px;
                      border-radius: 8px;
                      margin: 20px 0;
                      border-left: 4px solid #0B5394;
                    }
                    .message-subject {
                      font-size: 18px;
                      font-weight: 700;
                      color: #0B5394;
                      margin-bottom: 12px;
                    }
                    .message-preview {
                      color: #5f6368;
                      font-size: 14px;
                      line-height: 1.6;
                    }
                    .cta-button {
                      display: inline-block;
                      padding: 12px 24px;
                      background: #0B5394;
                      color: white;
                      text-decoration: none;
                      border-radius: 8px;
                      font-weight: 600;
                      margin-top: 20px;
                    }
                    .footer {
                      text-align: center;
                      margin-top: 30px;
                      color: #5f6368;
                      font-size: 14px;
                    }
                  </style>
                </head>
                <body>
                  <div class="header">
                    <h1 style="margin: 0; font-size: 28px;">✉️ New Message</h1>
                  </div>
                  <div class="content">
                    <p>Hi ${recipient.displayName},</p>
                    <p>You have a new message from <strong>${senderName}</strong> in <strong>${teamName}</strong>.</p>
                    
                    <div class="message-box">
                      <div class="message-subject">${messageData.subject}</div>
                      <div class="message-preview">
                        ${messageData.content.length > 200 ?
  messageData.content.substring(0, 200) + "..." :
  messageData.content}
                      </div>
                    </div>

                    <p style="color: #5f6368; font-size: 14px; margin-top: 20px;">
                      Log in to Gator Sports to read the full message and reply.
                    </p>

                    <div class="footer">
                      <p>This is an automated notification from Gator Sports</p>
                      <p style="font-size: 12px; color: #80868b;">
                        You're receiving this because you're a member of ${teamName}
                      </p>
                    </div>
                  </div>
                </body>
              </html>
            `,
          });

          logger.info(`Sent message notification to ${recipient.email}`);
        } catch (emailError) {
          logger.error(
            `Failed to send message notification to ${recipient.email}:`,
            emailError
          );
        }
      });

      await Promise.all(emailPromises);
      logger.info(`Successfully sent ${emailPromises.length} message notifications`);
    } catch (error) {
      logger.error("Error in sendMessageNotification:", error);
    }
  }
);
*/