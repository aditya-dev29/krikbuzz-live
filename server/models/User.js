const mongoose = require('mongoose');

// A user is either a "fan" (everyone who signs up in the app)
// or an "admin" (only created by scripts/seedAdmin.js).
const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    minlength: 2,
    maxlength: 50,
  },
  email: {
    type: String,
    required: true,
    unique: true, // no two users with the same email (this creates a unique index)
    lowercase: true, // "Foo@Example.com" is stored as "foo@example.com"
    trim: true,
  },
  // The bcrypt hash of the password. select: false means this field is left out of
  // every query result unless the code asks for it with .select('+passwordHash').
  passwordHash: {
    type: String,
    required: true,
    select: false,
  },
  role: {
    type: String,
    enum: ['fan', 'admin'],
    default: 'fan',
  },
  // Points earned from predictions (starts at 0, grows over time)
  totalPoints: {
    type: Number,
    default: 0,
    min: 0,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('User', userSchema);
