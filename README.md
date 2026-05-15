# PingIt - Real-time Chat Application

A full-stack real-time chat application built with Node.js, Express, MongoDB, and React.

## Project Structure

```
pingit/
├── backend/          # Express.js API server with Socket.IO
├── frontend/         # React + TypeScript frontend
└── README.md
```

## Features

- **Real-time messaging** via Socket.IO
- **User authentication** with JWT
- **Room management** for group chats
- **File uploads** support
- **Rate limiting** for API protection
- **Responsive UI** with React and Tailwind CSS

## Prerequisites

- Node.js (v18 or higher)
- MongoDB (local or Atlas)
- npm or yarn

## Getting Started

### Backend Setup

1. Navigate to the backend directory:
   ```bash
   cd backend
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Create a `.env` file (copy from `.env.example`):
   ```bash
   cp .env.example .env
   ```

4. Update `.env` with your configuration:
   - `MONGODB_URI`: Your MongoDB connection string
   - `JWT_SECRET`: Change to a strong random string for production
   - `PORT`: Server port (default: 4000)

5. Start the development server:
   ```bash
   npm run dev
   ```

### Frontend Setup

1. Navigate to the frontend directory:
   ```bash
   cd frontend
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Create a `.env` file (copy from `.env.example`):
   ```bash
   cp .env.example .env
   ```

4. Start the development server:
   ```bash
   npm run dev
   ```

The frontend will be available at `http://localhost:5174` (or the port shown in terminal).

## Available Scripts

### Backend

- `npm run dev` - Start development server with hot reload
- `npm start` - Start production server

### Frontend

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run preview` - Preview production build

## Environment Variables

### Backend (.env.example)

- `PORT` - Server port (default: 4000)
- `MONGODB_URI` - MongoDB connection string
- `JWT_SECRET` - Secret key for JWT signing
- `JWT_EXPIRES_IN` - JWT expiration time (default: 7d)
- `FRONTEND_URL` - Frontend URL for CORS
- `TRUST_PROXY` - Set to 1 if behind reverse proxy
- `RATE_LIMIT_WINDOW_MS` - Rate limit window in milliseconds
- `RATE_LIMIT_AUTH_MAX` - Max auth attempts per window
- `RATE_LIMIT_API_MAX` - Max API calls per window
- `UPLOAD_MAX_BYTES` - Max upload file size

### Frontend (.env)

- `VITE_API_URL` - Backend API URL (e.g., http://localhost:4000)

## Tech Stack

### Backend
- **Express.js** - Web framework
- **MongoDB** - Database
- **Mongoose** - ODM
- **Socket.IO** - Real-time communication
- **JWT** - Authentication
- **Multer** - File uploads
- **bcryptjs** - Password hashing

### Frontend
- **React 19** - UI framework
- **TypeScript** - Type safety
- **Vite** - Build tool
- **React Router** - Routing
- **Socket.IO Client** - Real-time updates
- **Tailwind CSS** - Styling

## API Endpoints

- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - Login user
- `GET /api/users` - Get all users
- `GET /api/rooms` - Get all rooms
- `POST /api/rooms` - Create new room
- `GET /api/messages/:roomId` - Get messages for a room
- `POST /api/messages` - Send message

## Socket Events

- `user_connected` - User connects
- `user_disconnected` - User disconnects
- `message_sent` - New message received
- `room_updated` - Room info updated

## License

ISC
