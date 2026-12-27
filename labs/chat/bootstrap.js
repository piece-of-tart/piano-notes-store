const admin = db.getSiblingDB("admin");
admin.auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD);
let status;
try {
  status = admin.runCommand({ replSetGetStatus: 1 });
} catch (error) {
  status = error;
}
if (status.ok !== 1) {
  if (status.code === 94) {
    rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "mongo-0.mongo:27017" }] });
  }
  quit(1);
}
if (!db.hello().isWritablePrimary || db.hello().setName !== "rs0") quit(1);
const chat = db.getSiblingDB("rocketchat");
if (!chat.getUser("chat")) {
  chat.createUser({
    user: "chat",
    pwd: process.env.APP_PASSWORD,
    roles: [{role: "readWrite", db: "rocketchat"}],
  });
}
